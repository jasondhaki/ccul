/**
 * Asset lease / hire purchase (ইজারা) contracts (docs/domain_and_financial_rules.md §7.5).
 * apply → approve/reject → disburse (vendor purchase voucher, rental schedule) → rentals on code 15
 * → buyout fee on code 15 → ownership transfer certificate. Repossession flags the contract only.
 */
import { randomUUID } from "node:crypto";
import type { ContractLifecycleStatus } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { normalizeBengaliDigits } from "@/lib/formatters";
import { businessToday, generateLeaseSchedule, isoDate, makeHolidayChecker, toDateOnly } from "@/lib/interest-calculator";
import { money, toDbMoney } from "@/lib/money";
import { amountInWords } from "@/lib/number-to-words";
import { buildMemberScopeWhere, HttpError } from "@/lib/rbac";
import { paymentModeGl } from "@/lib/receipt-codes";
import { verifyStepUp } from "@/lib/step-up";
import { beginPosting, lockAccountForUpdate, postJournalEntryInsideTx, type Tx } from "@/modules/ledger/service";
import type { SessionUser } from "@/types/auth";

export const LEASE_APPLY_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT"] as const;
export const LEASE_APPROVE_ROLES = ["SUPER_ADMIN", "MANAGER"] as const;
export const ASSET_CATEGORIES = ["VEHICLE", "AGRI_MACHINERY", "COMMERCIAL_EQUIP", "ELECTRONICS"] as const;

const amount = z.preprocess((v) => (typeof v === "string" ? normalizeBengaliDigits(v).trim() : v), z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, "validation.invalidAmount"));

export const applyLeaseSchema = z.object({
  memberId: z.string().min(1).max(64),
  assetName: z.string().trim().min(2, "validation.required").max(150),
  assetCategory: z.enum(ASSET_CATEGORIES),
  serialOrChassisNo: z.string().trim().max(80).optional(),
  registrationNo: z.string().trim().max(80).optional(),
  vendorName: z.string().trim().min(2, "validation.required").max(150),
  assetCost: amount,
  downPayment: amount,
  totalMarkupProfit: amount,
  totalRentals: z.number().int().min(3).max(120),
  buyoutResidualAmount: amount.optional().default("0"),
});
export type ApplyLeaseInput = z.infer<typeof applyLeaseSchema>;

export const disburseLeaseSchema = z.object({
  disbursementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER", "CHEQUE", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"]).default("BANK_TRANSFER"),
  chequeOrRefNo: z.string().trim().max(60).optional(),
  idempotencyKey: z.uuid(),
});

export const repossessSchema = z.object({ reason: z.string().trim().min(5, "validation.required").max(500), pin: z.string().min(1).max(200) });

const unprocessable = (code: string, message: string) => new HttpError(422, code, message);
const conflict = (from: ContractLifecycleStatus, to: string) => new HttpError(409, "INVALID_TRANSITION", `A ${from.toLowerCase()} lease cannot be ${to}.`);
type Meta = { ipAddress?: string | null; userAgent?: string | null };

async function holidayChecker(db: Tx | typeof prisma) {
  const rows = await db.holidayCalendar.findMany({ where: { isFriday: false }, select: { holidayDate: true } });
  return makeHolidayChecker(rows.map((r) => r.holidayDate));
}

/** Posted (non-reversed) receipt lines of a sub-type for this lease. */
const paidLines = (db: Tx | typeof prisma, leaseId: string, subTypeKey: string) =>
  db.receiptLineItem.count({ where: { targetSubAccountId: leaseId, subTypeKey, receipt: { status: "POSTED" } } });

export async function applyForLease(user: SessionUser, input: ApplyLeaseInput, meta: Meta = {}) {
  const cost = money(input.assetCost);
  const down = money(input.downPayment);
  if (cost.lt(1000)) throw unprocessable("LEASE_MIN_COST", "Asset cost must be at least 1,000.00.");
  if (down.gte(cost)) throw unprocessable("DOWN_PAYMENT_TOO_LARGE", "Down payment must be less than the asset cost.");
  const preview = generateLeaseSchedule({ assetCost: cost, downPayment: down, totalMarkupProfit: input.totalMarkupProfit, totalRentals: input.totalRentals, buyoutResidualAmount: input.buyoutResidualAmount, disbursementDate: businessToday(), isHoliday: makeHolidayChecker() });

  return prisma.$transaction(async (tx) => {
    const member = await tx.member.findFirst({ where: { AND: [{ id: input.memberId }, buildMemberScopeWhere(user)] }, select: { id: true, memberNumber: true, status: true } });
    if (!member) throw new HttpError(404, "MEMBER_NOT_FOUND", "Member not found.");
    if (member.status !== "ACTIVE") throw unprocessable("MEMBER_NOT_ACTIVE", `Member ${member.memberNumber} is not active.`);
    await tx.$queryRawUnsafe(`SELECT id FROM "Member" WHERE id = $1 FOR UPDATE`, member.id);
    let seq = (await tx.leaseAccount.count({ where: { memberId: member.id } })) + 1;
    while (await tx.leaseAccount.findUnique({ where: { leaseNumber: `LS-${member.memberNumber}-${String(seq).padStart(2, "0")}` }, select: { id: true } })) seq++;
    const leaseNumber = `LS-${member.memberNumber}-${String(seq).padStart(2, "0")}`;
    const lease = await tx.leaseAccount.create({
      data: {
        leaseNumber, memberId: member.id, assetName: input.assetName, assetCategory: input.assetCategory, serialOrChassisNo: input.serialOrChassisNo || null,
        registrationNo: input.registrationNo || null, vendorName: input.vendorName, assetCost: toDbMoney(cost), downPayment: toDbMoney(down),
        netFinancedAmount: toDbMoney(preview.netFinancedAmount), totalMarkupProfit: toDbMoney(preview.totalMarkupProfit), totalLeaseValue: toDbMoney(preview.totalLeaseValue),
        buyoutResidualAmount: toDbMoney(preview.buyoutResidualAmount), rentalAmount: toDbMoney(preview.rentalAmount), totalRentals: input.totalRentals,
        outstandingBalance: toDbMoney(preview.totalLeaseValue), lifecycleStatus: "PENDING_APPROVAL",
      },
    });
    await writeAudit(tx, { actor: user, action: "LEASE_APPLIED", entityType: "LeaseAccount", entityId: lease.id, after: { leaseNumber, asset: input.assetName, cost: cost.toFixed(2), down: down.toFixed(2), markup: input.totalMarkupProfit, rentals: input.totalRentals }, ...meta });
    return { id: lease.id, leaseNumber, rentalAmount: preview.rentalAmount.toFixed(2), totalLeaseValue: preview.totalLeaseValue.toFixed(2) };
  });
}

export async function decideLease(user: SessionUser, leaseId: string, decision: { approve: boolean; reason?: string }, meta: Meta = {}) {
  return prisma.$transaction(async (tx) => {
    await lockAccountForUpdate(tx, "LeaseAccount", leaseId);
    const lease = await tx.leaseAccount.findUniqueOrThrow({ where: { id: leaseId } });
    if (lease.lifecycleStatus !== "PENDING_APPROVAL") throw conflict(lease.lifecycleStatus, decision.approve ? "approved" : "rejected");
    if (!decision.approve && (!decision.reason || decision.reason.trim().length < 3)) throw unprocessable("REASON_REQUIRED", "Give a reason for rejecting the application.");
    if (!decision.approve && (await paidLines(tx, leaseId, "LEASE_DOWN_PAYMENT")) > 0) throw unprocessable("DOWN_PAYMENT_HELD", "Reverse the down-payment receipt before rejecting.");
    const updated = await tx.leaseAccount.update({ where: { id: leaseId }, data: decision.approve ? { lifecycleStatus: "APPROVED", approvedById: user.id } : { lifecycleStatus: "REJECTED" } });
    await writeAudit(tx, { actor: user, action: decision.approve ? "LEASE_APPROVED" : "LEASE_REJECTED", entityType: "LeaseAccount", entityId: leaseId, after: { lifecycleStatus: updated.lifecycleStatus, reason: decision.reason ?? null }, ...meta });
    return { id: leaseId, lifecycleStatus: updated.lifecycleStatus };
  });
}

/** Pays the vendor (Dr 1050 / Cr cash-bank), generates the rental schedule and activates the contract. */
export async function disburseLease(user: SessionUser, leaseId: string, input: z.infer<typeof disburseLeaseSchema>, meta: Meta = {}) {
  const prior = await prisma.paymentVoucher.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) return { voucherNumber: prior.voucherNumber, amount: money(prior.amount).toFixed(2), replay: true };
  const date = toDateOnly(input.disbursementDate);
  if (date > businessToday()) throw unprocessable("FUTURE_DATE", "Date cannot be in the future.");
  if (input.paymentMode !== "CASH" && !input.chequeOrRefNo) throw unprocessable("REFERENCE_REQUIRED", "Enter the cheque / transfer reference.");

  return prisma.$transaction(async (tx) => {
    const settings = await beginPosting(tx, date);
    await lockAccountForUpdate(tx, "LeaseAccount", leaseId);
    const lease = await tx.leaseAccount.findUniqueOrThrow({ where: { id: leaseId }, include: { member: { select: { fullNameEn: true, memberNumber: true } } } });
    if (lease.lifecycleStatus !== "APPROVED") throw conflict(lease.lifecycleStatus, "disbursed");
    if (money(lease.downPayment).gt(0) && (await paidLines(tx, leaseId, "LEASE_DOWN_PAYMENT")) === 0) throw unprocessable("DOWN_PAYMENT_PENDING", "Collect the down payment (code 15) before purchasing the asset.");

    const schedule = generateLeaseSchedule({ assetCost: lease.assetCost, downPayment: lease.downPayment, totalMarkupProfit: lease.totalMarkupProfit, totalRentals: lease.totalRentals, buyoutResidualAmount: lease.buyoutResidualAmount, disbursementDate: date, isHoliday: await holidayChecker(tx) });
    await tx.leaseRentalSchedule.createMany({
      data: schedule.rows.map((r) => ({ leaseAccountId: lease.id, installmentNo: r.installmentNo, dueDate: r.dueDate, expectedPrincipal: toDbMoney(r.expectedPrincipal), expectedProfit: toDbMoney(r.expectedProfit), expectedTotal: toDbMoney(r.expectedTotal) })),
    });

    const cost = money(lease.assetCost);
    const voucherId = randomUUID();
    const voucherNumber = `PV-${settings.nextVoucherNumber}`;
    await tx.systemSetting.update({ where: { id: "default" }, data: { nextVoucherNumber: { increment: 1 } } });
    const cashGl = paymentModeGl(input.paymentMode);
    const journal = await postJournalEntryInsideTx(tx, {
      entryDate: date, referenceType: "PAYMENT_VOUCHER", referenceId: voucherId, createdById: user.id,
      narration: `LEASE_ASSET_PURCHASE ${voucherNumber} — ${lease.assetName} for ${lease.leaseNumber}`,
      lines: [
        { glAccountCode: "1050", debit: cost, memberId: lease.memberId, subAccountNo: lease.leaseNumber },
        { glAccountCode: cashGl, credit: cost, memberId: lease.memberId },
      ],
    });
    const words = amountInWords(cost);
    await tx.paymentVoucher.create({
      data: {
        id: voucherId, idempotencyKey: input.idempotencyKey, voucherNumber, voucherDate: date, voucherType: "LEASE_ASSET_PURCHASE", memberId: lease.memberId, targetAccountId: lease.id,
        payeeName: lease.vendorName ?? "Vendor", amount: toDbMoney(cost), amountInWordsEn: words.en, amountInWordsBn: words.bn, paymentMode: input.paymentMode, chequeOrRefNo: input.chequeOrRefNo || null,
        narration: `Purchase of ${lease.assetName}${lease.serialOrChassisNo ? ` (${lease.serialOrChassisNo})` : ""} for lease ${lease.leaseNumber}`,
        debitGlCode: "1050", creditGlCode: cashGl, preparedById: user.id, approvedById: lease.approvedById, journalEntryId: journal.id,
      },
    });
    await tx.leaseAccount.update({ where: { id: lease.id }, data: { lifecycleStatus: "ACTIVE", disbursedAt: date, maturityDate: schedule.rows[schedule.rows.length - 1]!.dueDate } });
    await writeAudit(tx, { actor: user, action: "LEASE_DISBURSED", entityType: "LeaseAccount", entityId: lease.id, after: { voucherNumber, cost: cost.toFixed(2), rentals: schedule.rows.length, firstDue: isoDate(schedule.rows[0]!.dueDate) }, ...meta });
    return { voucherNumber, amount: cost.toFixed(2), replay: false };
  });
}

/** SETTLED + buyout fee received → TRANSFERRED_TO_MEMBER; unlocks the মালিকানা হস্তান্তর সনদ. */
export async function transferOwnership(user: SessionUser, leaseId: string, meta: Meta = {}) {
  return prisma.$transaction(async (tx) => {
    await lockAccountForUpdate(tx, "LeaseAccount", leaseId);
    const lease = await tx.leaseAccount.findUniqueOrThrow({ where: { id: leaseId } });
    if (lease.ownershipStatus !== "SAMITI_OWNED") throw new HttpError(409, "INVALID_TRANSITION", "Ownership has already changed.");
    if (lease.lifecycleStatus !== "SETTLED" || !money(lease.outstandingBalance).isZero()) throw unprocessable("RENTALS_OUTSTANDING", "All rentals must be paid first.");
    if (money(lease.buyoutResidualAmount).gt(0) && (await paidLines(tx, leaseId, "LEASE_BUYOUT")) === 0) throw unprocessable("BUYOUT_PENDING", "Collect the buyout fee (code 15) first.");
    const now = new Date();
    await tx.leaseAccount.update({ where: { id: leaseId }, data: { ownershipStatus: "TRANSFERRED_TO_MEMBER", transferCertIssuedAt: now } });
    await writeAudit(tx, { actor: user, action: "LEASE_OWNERSHIP_TRANSFERRED", entityType: "LeaseAccount", entityId: leaseId, after: { leaseNumber: lease.leaseNumber, at: now.toISOString() }, ...meta });
    return { id: leaseId, ownershipStatus: "TRANSFERRED_TO_MEMBER" as const };
  });
}

/**
 * DEFAULTER (or OVERDUE) → REPOSSESSED. PIN-gated. Flags the contract and ownership only:
 * valuing the seized asset and settling any deficit against the down payment is done by a manual JV.
 */
export async function repossessLease(user: SessionUser, leaseId: string, input: z.infer<typeof repossessSchema>, meta: Meta = {}) {
  await verifyStepUp(user, input.pin, { allowPassword: false, entityType: "LeaseAccount", entityId: leaseId, ...meta });
  return prisma.$transaction(async (tx) => {
    await lockAccountForUpdate(tx, "LeaseAccount", leaseId);
    const lease = await tx.leaseAccount.findUniqueOrThrow({ where: { id: leaseId } });
    if (!["DEFAULTER", "OVERDUE"].includes(lease.lifecycleStatus)) throw conflict(lease.lifecycleStatus, "repossessed");
    await tx.leaseAccount.update({ where: { id: leaseId }, data: { lifecycleStatus: "REPOSSESSED", ownershipStatus: "REPOSSESSED" } });
    await writeAudit(tx, { actor: user, action: "LEASE_REPOSSESSED", entityType: "LeaseAccount", entityId: leaseId, after: { reason: input.reason, outstanding: money(lease.outstandingBalance).toFixed(2) }, ...meta });
    return { id: leaseId, lifecycleStatus: "REPOSSESSED" as const };
  });
}

export async function listLeases(user: SessionUser) {
  return prisma.leaseAccount.findMany({
    where: { member: buildMemberScopeWhere(user) },
    orderBy: [{ createdAt: "desc" }],
    take: 300,
    select: {
      id: true, leaseNumber: true, assetName: true, assetCategory: true, assetCost: true, outstandingBalance: true, rentalAmount: true, paidRentalsCount: true, totalRentals: true,
      lifecycleStatus: true, ownershipStatus: true, createdAt: true, member: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true } },
    },
  });
}

export async function getLease(user: SessionUser, id: string) {
  const lease = await prisma.leaseAccount.findFirst({
    where: { id, member: buildMemberScopeWhere(user) },
    include: {
      member: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true, fatherOrHusbandName: true, presentAddress: true, nidOrBirthCertNo: true, photoUrl: true } },
      rentalSchedule: { orderBy: { installmentNo: "asc" } },
    },
  });
  if (!lease) throw new HttpError(404, "LEASE_NOT_FOUND", "Lease not found.");
  const [downPaid, buyoutPaid] = await Promise.all([paidLines(prisma, lease.id, "LEASE_DOWN_PAYMENT"), paidLines(prisma, lease.id, "LEASE_BUYOUT")]);
  return { ...lease, downPaymentReceived: downPaid > 0, buyoutReceived: buyoutPaid > 0 };
}
