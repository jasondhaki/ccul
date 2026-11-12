/**
 * Two-stage Field Officer collections, Stage 2: the Manager's end-of-day reconciliation desk
 * (docs/workflows_and_api_specification.md §2.2 Stage 2). Approve & Post commits every unposted
 * slip through postCollectionReceiptInsideTx in ONE transaction; a counted-cash variance is either
 * flagged (DISCREPANCY) or posted with an explicit shortage / excess adjusting journal.
 */
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { businessToday, isoDate } from "@/lib/interest-calculator";
import { money, sum, toDbMoney } from "@/lib/money";
import { HttpError } from "@/lib/rbac";
import { NOTE_DENOMINATIONS } from "@/lib/receipt-codes";
import { beginPosting, lockAccountForUpdate, postJournalEntryInsideTx } from "@/modules/ledger/service";
import type { SessionUser } from "@/types/auth";
import { itemToReceiptInput, type StagedLine } from "./field";
import { queueCreditAlerts } from "@/modules/notifications/credit-alerts";
import { amountString, postCollectionReceiptInsideTx } from "./service";

export const BATCH_VIEW_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "AUDITOR"] as const;
export const BATCH_VERIFY_ROLES = ["SUPER_ADMIN", "MANAGER"] as const;
/** Cash shortage is charged to miscellaneous expense, cash excess to miscellaneous income (both reviewable in the journal). */
export const SHORTAGE_GL = "5090";
export const EXCESS_GL = "4090";

const count = z.coerce.number().int().min(0).max(100_000);
export const verifyBatchSchema = z
  .object({
    action: z.enum(["POST", "FLAG"]),
    totalSubmittedCash: amountString,
    denominations: z.object(Object.fromEntries(NOTE_DENOMINATIONS.map((n) => [String(n), count.optional()]))).optional(),
    looseCash: amountString.optional(),
    discrepancyNotes: z.string().trim().max(500).optional(),
    acceptVariance: z.boolean().optional(),
  })
  .refine((v) => v.action !== "FLAG" || (v.discrepancyNotes?.length ?? 0) >= 5, { path: ["discrepancyNotes"], message: "validation.required" });
export type VerifyBatchInput = z.infer<typeof verifyBatchSchema>;

const unprocessable = (code: string, message: string) => new HttpError(422, code, message);

/** Σ notes × face value + loose cash/coins. */
export function countedCash(denominations: VerifyBatchInput["denominations"], looseCash?: string) {
  return sum([...NOTE_DENOMINATIONS.map((n) => money(n).mul(denominations?.[String(n)] ?? 0)), money(looseCash ?? "0")]);
}

const s = (v: Parameters<typeof money>[0]) => money(v).toFixed(2);

/** Left pane: batches awaiting review (any date) plus today's verified ones. */
export async function listBatchesForReview() {
  const batches = await prisma.collectionBatch.findMany({
    where: { OR: [{ status: { in: ["SUBMITTED", "DISCREPANCY"] } }, { status: "VERIFIED", verifiedAt: { gte: businessToday() } }] },
    orderBy: [{ status: "desc" }, { submittedAt: "asc" }],
    include: { officer: { select: { fullNameEn: true, fullNameBn: true, assignedArea: { select: { nameEn: true, nameBn: true } } } }, _count: { select: { items: true } } },
  });
  return batches.map((b) => ({
    id: b.id,
    batchNumber: b.batchNumber,
    collectionDate: isoDate(b.collectionDate),
    status: b.status,
    officerEn: b.officer.fullNameEn,
    officerBn: b.officer.fullNameBn,
    areaEn: b.officer.assignedArea?.nameEn ?? null,
    areaBn: b.officer.assignedArea?.nameBn ?? null,
    itemCount: b._count.items,
    totalExpectedCash: s(b.totalExpectedCash),
  }));
}
export type ReviewBatchRow = Awaited<ReturnType<typeof listBatchesForReview>>[number];

/** Right pane: every slip with its lines. */
export async function getBatchForReview(id: string) {
  const b = await prisma.collectionBatch.findUnique({
    where: { id },
    include: {
      officer: { select: { fullNameEn: true, fullNameBn: true } },
      verifiedBy: { select: { fullNameEn: true } },
      items: { orderBy: { collectedAt: "asc" }, include: { member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } } } },
      postedReceipts: { select: { id: true, receiptNumber: true } },
    },
  });
  if (!b) throw new HttpError(404, "BATCH_NOT_FOUND", "Batch not found.");
  const receiptNo = new Map(b.postedReceipts.map((r) => [r.id, r.receiptNumber]));
  return {
    id: b.id,
    batchNumber: b.batchNumber,
    collectionDate: isoDate(b.collectionDate),
    status: b.status,
    officerEn: b.officer.fullNameEn,
    officerBn: b.officer.fullNameBn,
    submittedAt: b.submittedAt?.toISOString() ?? null,
    verifiedBy: b.verifiedBy?.fullNameEn ?? null,
    verifiedAt: b.verifiedAt?.toISOString() ?? null,
    totalExpectedCash: s(b.totalExpectedCash),
    totalSubmittedCash: s(b.totalSubmittedCash),
    totalMfs: s(sum(b.items.filter((i) => i.paymentMode !== "CASH").map((i) => i.totalAmount))),
    discrepancyNotes: b.discrepancyNotes,
    items: b.items.map((i) => ({
      id: i.id,
      slipNo: i.provisionalSlipNo,
      memberNumber: i.member.memberNumber,
      nameEn: i.member.fullNameEn,
      nameBn: i.member.fullNameBn,
      paymentMode: i.paymentMode,
      externalTrxId: i.externalTrxId,
      total: s(i.totalAmount),
      collectedAt: i.collectedAt.toISOString(),
      lines: i.lineItemsJson as unknown as StagedLine[],
      receiptId: i.postedReceiptId,
      receiptNumber: i.postedReceiptId ? (receiptNo.get(i.postedReceiptId) ?? null) : null,
    })),
  };
}
export type ReviewBatch = Awaited<ReturnType<typeof getBatchForReview>>;

/** POST /api/collections/batches/[batchId]/verify — FLAG as DISCREPANCY, or atomically post the whole batch. */
export async function verifyBatch(user: SessionUser, batchId: string, input: VerifyBatchInput, meta: { ipAddress?: string | null; userAgent?: string | null } = {}) {
  const head = await prisma.collectionBatch.findUnique({ where: { id: batchId }, select: { collectionDate: true } });
  if (!head) throw new HttpError(404, "BATCH_NOT_FOUND", "Batch not found.");
  const submitted = money(input.totalSubmittedCash);
  if (input.denominations && !countedCash(input.denominations, input.looseCash).eq(submitted)) {
    throw unprocessable("DENOMINATION_MISMATCH", `Counted notes total ${countedCash(input.denominations, input.looseCash).toFixed(2)}, not ${submitted.toFixed(2)}.`);
  }

  let posted: string[] = [];
  await prisma.$transaction(
    async (tx) => {
      // Lock order matches every posting path: SystemSetting → batch row → accounts.
      await beginPosting(tx, head.collectionDate);
      await lockAccountForUpdate(tx, "CollectionBatch", batchId);
      const batch = await tx.collectionBatch.findUniqueOrThrow({ where: { id: batchId }, include: { items: { where: { isPostedToLedger: false }, orderBy: { collectedAt: "asc" } } } });
      if (batch.status !== "SUBMITTED" && batch.status !== "DISCREPANCY") {
        throw new HttpError(409, "BATCH_NOT_REVIEWABLE", `Batch ${batch.batchNumber} is ${batch.status.toLowerCase()}; only submitted batches can be verified.`);
      }
      if (batch.officerId === user.id) throw new HttpError(403, "SELF_VERIFICATION", "You cannot verify a batch you collected.");
      const expected = money(batch.totalExpectedCash);
      const variance = submitted.minus(expected); // + excess, − shortage
      const before = { status: batch.status, expectedCash: expected.toFixed(2), submittedCash: s(batch.totalSubmittedCash) };
      const counted = { submittedCash: submitted.toFixed(2), denominations: input.denominations ?? null, looseCash: input.looseCash ?? null };

      if (input.action === "FLAG") {
        await tx.collectionBatch.update({ where: { id: batch.id }, data: { status: "DISCREPANCY", totalSubmittedCash: toDbMoney(submitted), discrepancyNotes: input.discrepancyNotes } });
        await writeAudit(tx, { actor: user, action: "FLAG_BATCH_DISCREPANCY", entityType: "CollectionBatch", entityId: batch.id, before, after: { status: "DISCREPANCY", variance: variance.toFixed(2), notes: input.discrepancyNotes, ...counted }, ...meta });
        return;
      }

      if (!variance.isZero() && !(input.acceptVariance && (input.discrepancyNotes?.length ?? 0) >= 5)) {
        throw unprocessable("CASH_VARIANCE", `Counted cash differs from expected by ${variance.toFixed(2)}. Flag the batch, or confirm the variance with a note.`);
      }
      if (batch.items.length === 0) throw unprocessable("EMPTY_BATCH", "There are no unposted slips in this batch.");

      const officer = { id: batch.officerId, role: "FIELD_OFFICER" as const }; // receipts are credited to the collecting officer
      const receipts: string[] = [];
      for (const item of batch.items) {
        let receipt;
        try {
          receipt = await postCollectionReceiptInsideTx(tx, officer, itemToReceiptInput(item, batch.collectionDate), { reconciliationBatchId: batch.id, ...meta });
        } catch (err) {
          if (err instanceof HttpError) throw new HttpError(err.statusCode, err.code, `Slip ${item.provisionalSlipNo}: ${err.message}`);
          throw err;
        }
        await tx.collectionBatchItem.update({ where: { id: item.id }, data: { isPostedToLedger: true, postedReceiptId: receipt.id } });
        receipts.push(receipt.receiptNumber);
      }
      posted = receipts;

      let adjustment: string | null = null;
      if (!variance.isZero()) {
        const amount = variance.abs();
        const journal = await postJournalEntryInsideTx(tx, {
          entryDate: batch.collectionDate,
          referenceType: "FIELD_BATCH_VARIANCE",
          referenceId: batch.id,
          narration: `Field batch ${batch.batchNumber} cash ${variance.isNeg() ? "shortage" : "excess"}: ${input.discrepancyNotes}`,
          createdById: user.id,
          lines: variance.isNeg()
            ? [{ glAccountCode: SHORTAGE_GL, debit: amount }, { glAccountCode: "1010", credit: amount }]
            : [{ glAccountCode: "1010", debit: amount }, { glAccountCode: EXCESS_GL, credit: amount }],
        });
        adjustment = journal.entryNumber;
      }

      await tx.collectionBatch.update({
        where: { id: batch.id },
        data: { status: "VERIFIED", totalSubmittedCash: toDbMoney(submitted), verifiedById: user.id, verifiedAt: new Date(), discrepancyNotes: input.discrepancyNotes || batch.discrepancyNotes },
      });
      await writeAudit(tx, {
        actor: user,
        action: "VERIFY_FIELD_BATCH",
        entityType: "CollectionBatch",
        entityId: batch.id,
        before,
        after: { status: "VERIFIED", receipts, variance: variance.toFixed(2), adjustmentJournal: adjustment, notes: input.discrepancyNotes ?? null, ...counted },
        ...meta,
      });
    },
    { timeout: 120_000 },
  );
  queueCreditAlerts(posted); // only reached once the whole batch has committed
  return getBatchForReview(batchId);
}
