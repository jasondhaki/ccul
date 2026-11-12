/**
 * Two-stage Field Officer collections, Stage 1 (docs/workflows_and_api_specification.md §2.2).
 * Staging writes ONLY CollectionBatch / CollectionBatchItem: no receipt number, no GL, no sub-ledger.
 * Each staged item is dry-run through the real receipt engine (then rolled back) so the manager's
 * end-of-day commit cannot fail on an item the officer already gave the member a slip for.
 */
import { Prisma, type CollectionBatchItem } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { addDays, businessToday, daysInMonth, isoDate, utcDate } from "@/lib/interest-calculator";
import { money, sum, toDbMoney, ZERO } from "@/lib/money";
import { buildMemberScopeWhere, HttpError } from "@/lib/rbac";
import { FIELD_PAYMENT_MODES, FIELD_SUBTYPES, RECEIPT_CODE_LIST } from "@/lib/receipt-codes";
import type { SessionUser } from "@/types/auth";
import { getTerminalContext } from "./queries";
import { amountString, postCollectionReceiptInsideTx, type CreateReceiptInput } from "./service";

export const FIELD_ROLES = ["FIELD_OFFICER"] as const;
const NOT_COLLECTIBLE = ["CLOSED", "DECEASED"] as const;

export const stageItemSchema = z
  .object({
    idempotencyKey: z.uuid(),
    memberId: z.string().min(1).max(64),
    paymentMode: z.enum(FIELD_PAYMENT_MODES),
    externalTrxId: z.string().trim().max(60).optional(),
    lineItems: z
      .array(z.object({ rowCode: z.enum(RECEIPT_CODE_LIST), subTypeKey: z.string().min(1).max(40), targetSubAccountId: z.string().max(64).optional(), amount: amountString }))
      .min(1)
      .max(20),
    expectedTotalAmount: amountString,
  })
  .refine((r) => r.paymentMode === "CASH" || !!r.externalTrxId, { path: ["externalTrxId"], message: "validation.required" });
export type StageItemInput = z.infer<typeof stageItemSchema>;

/** Shape persisted in CollectionBatchItem.lineItemsJson. */
export interface StagedLine {
  rowCode: (typeof RECEIPT_CODE_LIST)[number];
  subTypeKey: string;
  accountNumber: string | null;
  targetSubAccountId: string | null;
  amount: string;
}

const unprocessable = (code: string, message: string) => new HttpError(422, code, message);
const officerCode = (u: { username: string }) => u.username.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16) || "FO";
const ymd = (d: Date) => isoDate(d).replace(/-/g, "");

/** The receipt a staged item becomes at commit. The item's idempotency key is reused, so a commit replays safely. */
type ItemLike = Pick<CollectionBatchItem, "idempotencyKey" | "memberId" | "paymentMode" | "externalTrxId" | "provisionalSlipNo" | "lineItemsJson"> & { totalAmount: Prisma.Decimal | string };
export function itemToReceiptInput(item: ItemLike, collectionDate: Date): CreateReceiptInput {
  const lines = item.lineItemsJson as unknown as StagedLine[];
  return {
    idempotencyKey: item.idempotencyKey,
    memberId: item.memberId,
    receiptDate: isoDate(collectionDate),
    paymentMode: item.paymentMode,
    bankOrMfsReference: item.externalTrxId ?? undefined,
    remarks: `Field slip ${item.provisionalSlipNo}`,
    lineItems: lines.map((l) => ({ rowCode: l.rowCode, subTypeKey: l.subTypeKey, targetSubAccountId: l.targetSubAccountId ?? undefined, accountNumber: l.accountNumber ?? undefined, amount: l.amount })),
    expectedTotalAmount: money(item.totalAmount).toFixed(2),
  };
}

class DryRunRollback extends Error {}

const itemInclude = { batch: { select: { id: true, batchNumber: true, officerId: true, status: true, collectionDate: true } }, member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } } } satisfies Prisma.CollectionBatchItemInclude;
export type StagedItem = Prisma.CollectionBatchItemGetPayload<{ include: typeof itemInclude }>;

/** POST /api/collections/batch-items — idempotent per client UUID. */
export async function stageBatchItem(user: SessionUser, input: StageItemInput, meta: { ipAddress?: string | null; userAgent?: string | null } = {}): Promise<{ item: StagedItem; replay: boolean }> {
  const replay = async () => {
    const existing = await prisma.collectionBatchItem.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: itemInclude });
    if (existing && (existing.batch.officerId !== user.id || existing.memberId !== input.memberId)) throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "This idempotency key belongs to another collection.");
    return existing;
  };
  const prior = await replay();
  if (prior) return { item: prior, replay: true };

  // Scope isolation: 404 unless the member is assigned to this officer or their area.
  const ctx = await getTerminalContext(user, { memberId: input.memberId });
  if ((NOT_COLLECTIBLE as readonly string[]).includes(ctx.member.status)) throw unprocessable("MEMBER_NOT_ACTIVE", `Member ${ctx.member.memberNumber} is ${ctx.member.status.toLowerCase()}.`);

  const lines: StagedLine[] = input.lineItems.map((l) => {
    if (!FIELD_SUBTYPES.has(l.subTypeKey)) throw unprocessable("COUNTER_ONLY", `${l.subTypeKey} must be collected at the counter.`);
    const opts = ctx.options[l.rowCode].filter((o) => o.subTypeKey === l.subTypeKey && (!l.targetSubAccountId || o.targetId === l.targetSubAccountId));
    if (opts.length !== 1) throw unprocessable("INVALID_TARGET", `Choose one account for code ${l.rowCode} ${l.subTypeKey}.`);
    if (money(l.amount).lte(0)) throw unprocessable("ZERO_LINE", "Remove rows with a zero amount.");
    return { rowCode: l.rowCode, subTypeKey: l.subTypeKey, accountNumber: opts[0]!.accountNumber, targetSubAccountId: opts[0]!.targetId, amount: money(l.amount).toFixed(2) };
  });
  const seen = new Set(lines.map((l) => `${l.subTypeKey}:${l.targetSubAccountId}`));
  if (seen.size !== lines.length) throw unprocessable("DUPLICATE_LINE", "The same account appears twice.");
  const total = sum(lines.map((l) => l.amount));
  if (!total.eq(money(input.expectedTotalAmount))) throw unprocessable("TOTAL_MISMATCH", `Lines total ${total.toFixed(2)} but the slip total is ${money(input.expectedTotalAmount).toFixed(2)}.`);

  const today = businessToday();
  const draft = { idempotencyKey: input.idempotencyKey, memberId: ctx.member.id, paymentMode: input.paymentMode, externalTrxId: input.externalTrxId ?? null, provisionalSlipNo: "DRY-RUN", totalAmount: toDbMoney(total), lineItemsJson: lines as unknown as Prisma.JsonValue };

  // Dry run: this member's still-unposted slips, then the new one, through the real engine; always rolled back.
  const pending = await prisma.collectionBatchItem.findMany({ where: { memberId: ctx.member.id, isPostedToLedger: false, batch: { status: { in: ["OPEN", "SUBMITTED", "DISCREPANCY"] } } }, include: { batch: { select: { collectionDate: true } } }, orderBy: { collectedAt: "asc" } });
  try {
    await prisma.$transaction(
      async (tx) => {
        for (const p of pending) await postCollectionReceiptInsideTx(tx, user, itemToReceiptInput(p, p.batch.collectionDate));
        await postCollectionReceiptInsideTx(tx, user, itemToReceiptInput(draft, today));
        throw new DryRunRollback();
      },
      { timeout: 20_000 },
    );
  } catch (err) {
    if (!(err instanceof DryRunRollback)) throw err;
  }

  try {
    const item = await prisma.$transaction(async (tx) => {
      // Serializes one officer's concurrent submissions so batch / slip numbering never collides.
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `cmccul:field-batch:${user.id}`);
      let batch = await tx.collectionBatch.findFirst({ where: { officerId: user.id, collectionDate: today, status: "OPEN" } });
      if (!batch) {
        const seq = (await tx.collectionBatch.count({ where: { officerId: user.id, collectionDate: today } })) + 1;
        batch = await tx.collectionBatch.create({
          data: { batchNumber: `BATCH-${ymd(today)}-${officerCode(user)}-${seq}`, officerId: user.id, areaId: user.assignedAreaId, collectionDate: today },
        });
      }
      const n = (await tx.collectionBatchItem.count({ where: { batchId: batch.id } })) + 1;
      const created = await tx.collectionBatchItem.create({
        data: { ...draft, lineItemsJson: lines as unknown as Prisma.InputJsonValue, batchId: batch.id, provisionalSlipNo: `FS-${batch.batchNumber.slice(6)}-${String(n).padStart(3, "0")}` },
        include: itemInclude,
      });
      if (input.paymentMode === "CASH") await tx.collectionBatch.update({ where: { id: batch.id }, data: { totalExpectedCash: { increment: toDbMoney(total) } } });
      await writeAudit(tx, {
        actor: user,
        action: "STAGE_FIELD_COLLECTION",
        entityType: "CollectionBatchItem",
        entityId: created.id,
        after: { slip: created.provisionalSlipNo, batch: batch.batchNumber, memberNumber: ctx.member.memberNumber, total: total.toFixed(2), paymentMode: input.paymentMode, lines },
        ...meta,
      });
      return created;
    });
    return { item, replay: false };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && String(err.meta?.target ?? "").includes("idempotencyKey")) {
      const raced = await replay();
      if (raced) return { item: raced, replay: true };
    }
    throw err;
  }
}

/** POST /api/collections/batches/[batchId]/submit — OPEN → SUBMITTED, officer's own non-empty batch only. */
export async function submitBatch(user: SessionUser, batchId: string, meta: { ipAddress?: string | null; userAgent?: string | null } = {}) {
  return prisma.$transaction(async (tx) => {
    const batch = await tx.collectionBatch.findFirst({ where: { id: batchId, officerId: user.id }, include: { _count: { select: { items: true } } } });
    if (!batch) throw new HttpError(404, "BATCH_NOT_FOUND", "Batch not found.");
    if (batch.status !== "OPEN") throw new HttpError(409, "BATCH_NOT_OPEN", `Batch ${batch.batchNumber} is already ${batch.status.toLowerCase()}.`);
    if (batch._count.items === 0) throw unprocessable("EMPTY_BATCH", "There are no collections in this batch.");
    const { count } = await tx.collectionBatch.updateMany({ where: { id: batch.id, status: "OPEN" }, data: { status: "SUBMITTED", submittedAt: new Date() } });
    if (count !== 1) throw new HttpError(409, "BATCH_NOT_OPEN", "Batch was already submitted.");
    await writeAudit(tx, { actor: user, action: "SUBMIT_FIELD_BATCH", entityType: "CollectionBatch", entityId: batch.id, before: { status: "OPEN" }, after: { status: "SUBMITTED", items: batch._count.items, expectedCash: money(batch.totalExpectedCash).toFixed(2) }, ...meta });
    return tx.collectionBatch.findUniqueOrThrow({ where: { id: batch.id } });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Read models for the (field-mobile) screens
// ─────────────────────────────────────────────────────────────────────────────

const s = (d: Prisma.Decimal | ReturnType<typeof money>) => money(d).toFixed(2);
const openAmt = (due: Prisma.Decimal, paid: Prisma.Decimal) => {
  const v = money(due).minus(money(paid));
  return v.gt(0) ? v : ZERO;
};

/** Today's due list: every collectible member in the officer's scope with dues through month-end. */
export async function getFieldDueList(user: SessionUser) {
  const today = businessToday();
  const monthEnd = utcDate(today.getUTCFullYear(), today.getUTCMonth() + 1, daysInMonth(today.getUTCFullYear(), today.getUTCMonth() + 1));
  const members = await prisma.member.findMany({
    where: { AND: [buildMemberScopeWhere(user), { status: { notIn: [...NOT_COLLECTIBLE] } }] },
    orderBy: { memberNumber: "asc" },
    select: {
      id: true, memberNumber: true, fullNameEn: true, fullNameBn: true, mobileNumber: true, churchName: true, status: true,
      termDeposits: { where: { status: { notIn: ["CLOSED", "MATURED"] } }, select: { installmentSchedule: { where: { isPaid: false, dueDate: { lte: monthEnd } }, select: { amountDue: true, amountPaid: true } } } },
      loans: {
        where: { lifecycleStatus: { in: ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] } },
        select: { lifecycleStatus: true, repaymentSchedule: { where: { isPaid: false, dueDate: { lte: monthEnd } }, select: { principalDue: true, principalPaid: true, interestDue: true, interestPaid: true } } },
      },
      batchItems: { where: { batch: { officerId: user.id, collectionDate: today } }, select: { totalAmount: true } },
    },
  });
  return members
    .map((m) => {
      const schemeDue = sum(m.termDeposits.flatMap((t) => t.installmentSchedule.map((r) => openAmt(r.amountDue, r.amountPaid))));
      const loanDue = sum(m.loans.flatMap((l) => l.repaymentSchedule.map((r) => openAmt(r.principalDue, r.principalPaid).plus(openAmt(r.interestDue, r.interestPaid)))));
      return {
        id: m.id, memberNumber: m.memberNumber, fullNameEn: m.fullNameEn, fullNameBn: m.fullNameBn, mobileNumber: m.mobileNumber, churchName: m.churchName,
        isDefaulter: m.loans.some((l) => l.lifecycleStatus === "DEFAULTER"),
        schemeDue: s(schemeDue), loanDue: s(loanDue), totalDue: s(schemeDue.plus(loanDue)),
        collectedToday: s(sum(m.batchItems.map((b) => b.totalAmount))),
      };
    })
    .sort((a, b) => Number(money(b.totalDue).gt(0) && b.collectedToday === "0.00") - Number(money(a.totalDue).gt(0) && a.collectedToday === "0.00"));
}
export type FieldDueRow = Awaited<ReturnType<typeof getFieldDueList>>[number];

/** The officer's open/in-review batches plus the last 7 days of history. */
export async function getMyBatches(user: SessionUser) {
  const since = addDays(businessToday(), -7);
  const batches = await prisma.collectionBatch.findMany({
    where: { officerId: user.id, OR: [{ status: { in: ["OPEN", "SUBMITTED", "DISCREPANCY"] } }, { collectionDate: { gte: since } }] },
    orderBy: [{ collectionDate: "desc" }, { createdAt: "desc" }],
    take: 15,
    include: { items: { orderBy: { collectedAt: "asc" }, include: { member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } } } } },
  });
  return batches.map((b) => ({
    id: b.id,
    batchNumber: b.batchNumber,
    collectionDate: isoDate(b.collectionDate),
    status: b.status,
    totalExpectedCash: s(b.totalExpectedCash),
    totalMfs: s(sum(b.items.filter((i) => i.paymentMode !== "CASH").map((i) => i.totalAmount))),
    discrepancyNotes: b.discrepancyNotes,
    items: b.items.map((i) => ({
      id: i.id, slipNo: i.provisionalSlipNo, memberNumber: i.member.memberNumber, nameEn: i.member.fullNameEn, nameBn: i.member.fullNameBn,
      paymentMode: i.paymentMode, externalTrxId: i.externalTrxId, total: s(i.totalAmount), collectedAt: i.collectedAt.toISOString(), posted: i.isPostedToLedger,
    })),
  }));
}
export type MyBatch = Awaited<ReturnType<typeof getMyBatches>>[number];

export const FIELD_SHEET_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT"] as const;

/**
 * দৈনিক মাঠ আদায় শীট — the printable sheet an officer carries: their scoped members with dues to
 * month end. Built by evaluating the due list exactly as that officer would see it.
 */
export async function getFieldCollectionSheet(officerId: string) {
  const officer = await prisma.user.findUnique({
    where: { id: officerId },
    select: { id: true, username: true, fullNameEn: true, fullNameBn: true, role: true, status: true, assignedAreaId: true, preferredLanguage: true, tokenVersion: true, assignedArea: { select: { nameEn: true, nameBn: true } } },
  });
  if (!officer || officer.role !== "FIELD_OFFICER") throw new HttpError(404, "OFFICER_NOT_FOUND", "Field officer not found.");
  const { assignedArea, ...asUser } = officer;
  const rows = (await getFieldDueList(asUser)).sort((a, b) => a.memberNumber.localeCompare(b.memberNumber));
  return {
    date: isoDate(businessToday()),
    officer: { id: officer.id, fullNameEn: officer.fullNameEn, fullNameBn: officer.fullNameBn ?? officer.fullNameEn, areaEn: assignedArea?.nameEn ?? "", areaBn: assignedArea?.nameBn ?? "" },
    rows,
    totalDue: s(sum(rows.map((r) => money(r.totalDue)))),
  };
}
export type FieldCollectionSheet = Awaited<ReturnType<typeof getFieldCollectionSheet>>;

export async function listFieldOfficers() {
  return prisma.user.findMany({ where: { role: "FIELD_OFFICER", status: "ACTIVE" }, orderBy: { fullNameEn: "asc" }, select: { id: true, fullNameEn: true, fullNameBn: true } });
}
