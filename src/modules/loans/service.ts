/**
 * Cooperative loans (ঋণ): application → approval → atomic disbursement with lien locking,
 * plus the LPPF death/disability write-off (docs/domain_and_financial_rules.md §7,
 * docs/workflows_and_api_specification.md §1). Repayments and settlement live in the receipt engine.
 *
 * Pledge rows (LoanGuarantor, including the borrower's own pledge as relationship "SELF") are created
 * inactive at application and become active liens only when the loan is disbursed.
 */
import { randomUUID } from "node:crypto";
import type { ContractLifecycleStatus, LoanType } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { normalizeBengaliDigits } from "@/lib/formatters";
import { businessToday, generateLoanSchedule, isoDate, makeHolidayChecker, toDateOnly } from "@/lib/interest-calculator";
import { Decimal, money, round2, sum, toDbMoney, ZERO } from "@/lib/money";
import { amountInWords } from "@/lib/number-to-words";
import { buildMemberScopeWhere, HttpError } from "@/lib/rbac";
import { paymentModeGl } from "@/lib/receipt-codes";
import { verifyStepUp } from "@/lib/step-up";
import { setLoanLiens } from "@/modules/collections/service";
import { beginPosting, lockAccountForUpdate, postJournalEntryInsideTx, postSubLedgerTx, type Tx } from "@/modules/ledger/service";
import type { SessionUser } from "@/types/auth";

export const LOAN_APPLY_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT"] as const;
export const LOAN_APPROVE_ROLES = ["SUPER_ADMIN", "MANAGER"] as const;

/** Product limits (domain §7.1). */
export const LOAN_RULES = {
  minShareRatio: new Decimal("0.10"), // GENERAL_LOAN: share balance ≥ 10% of principal
  mssMinPaidInstallments: 36,
  mssDefaultMaxPercent: new Decimal("80"),
  fdrMaxPercent: new Decimal("90"),
  emergencyMaxPrincipal: new Decimal("50000"),
  emergencyTenure: [3, 12] as const,
  defaultLppfPercent: new Decimal("1"),
};

const amount = z.preprocess((v) => (typeof v === "string" ? normalizeBengaliDigits(v).trim() : v), z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, "validation.invalidAmount"));
const optAmount = amount.optional().default("0");

export const applyLoanSchema = z.object({
  memberId: z.string().min(1).max(64),
  loanType: z.enum(["GENERAL_LOAN", "MSS_BACKED_LOAN", "FDR_BACKED_LOAN", "EMERGENCY_LOAN"]),
  principal: amount,
  interestRate: z.preprocess((v) => (typeof v === "string" ? normalizeBengaliDigits(v).trim() : v), z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, "validation.invalidPercent")),
  interestMethod: z.enum(["REDUCING_BALANCE", "FLAT_RATE"]).default("REDUCING_BALANCE"),
  tenureMonths: z.number().int().min(1).max(120),
  purpose: z.string().trim().min(3, "validation.required").max(300),
  ownPledgeShare: optAmount,
  ownPledgeSavings: optAmount,
  guarantors: z
    .array(z.object({ memberId: z.string().min(1).max(64), pledgedShare: optAmount, pledgedSavings: optAmount, relationship: z.string().trim().max(60).optional() }))
    .max(5)
    .default([]),
  backedByTermDepositId: z.string().max(64).optional(),
  backedByFdrId: z.string().max(64).optional(),
});
export type ApplyLoanInput = z.infer<typeof applyLoanSchema>;

export const disburseSchema = z.object({
  disbursementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER", "CHEQUE", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"]).default("CASH"),
  chequeOrRefNo: z.string().trim().max(60).optional(),
  lppfAmount: amount.optional(),
  loanFormFee: optAmount,
  idempotencyKey: z.uuid(),
});

export const lppfClaimSchema = z.object({
  reason: z.enum(["DEATH", "DISABILITY"]),
  narration: z.string().trim().min(5, "validation.required").max(500),
  pin: z.string().min(1).max(200),
  idempotencyKey: z.uuid(),
});

const unprocessable = (code: string, message: string) => new HttpError(422, code, message);
const conflict = (from: ContractLifecycleStatus, to: string) => new HttpError(409, "INVALID_TRANSITION", `A ${from.toLowerCase()} loan cannot be ${to}.`);
type Meta = { ipAddress?: string | null; userAgent?: string | null };
type Db = Tx | typeof prisma;

// ─────────────────────────────────────────────────────────────────────────────
// Pledge capacity (AvailableToPledge = balance − existing lien)
// ─────────────────────────────────────────────────────────────────────────────

/** Unencumbered share/savings for a member, plus pending pledges already promised on other applications. */
export async function pledgeCapacity(db: Db, memberId: string) {
  const [share, savings, pending] = await Promise.all([
    db.shareAccount.findUnique({ where: { memberId }, select: { id: true, accountNumber: true, totalBalance: true, lienLockedAmount: true } }),
    db.savingsAccount.findFirst({ where: { memberId, status: { not: "CLOSED" } }, orderBy: { openedDate: "asc" }, select: { id: true, accountNumber: true, currentBalance: true, lienLockedAmount: true } }),
    db.loanGuarantor.findMany({
      where: { guarantorMemberId: memberId, isLienActive: false, releasedAt: null, loanAccount: { lifecycleStatus: { in: ["PENDING_APPROVAL", "APPROVED"] } } },
      select: { pledgedShareAmount: true, pledgedSavingsAmt: true, loanAccountId: true },
    }),
  ]);
  return {
    share: share ? { id: share.id, accountNumber: share.accountNumber, available: Decimal.max(ZERO, money(share.totalBalance).minus(money(share.lienLockedAmount))) } : null,
    savings: savings ? { id: savings.id, accountNumber: savings.accountNumber, available: Decimal.max(ZERO, money(savings.currentBalance).minus(money(savings.lienLockedAmount))) } : null,
    pending,
  };
}

/** UI helper: what a member can pledge (as borrower or guarantor) and which deposits can back a loan. */
export async function getLoanMemberContext(user: SessionUser, memberNumber: string) {
  const member = await prisma.member.findFirst({
    where: { AND: [{ memberNumber: memberNumber.trim().replace(/^CMCCUL:M:/i, "") }, buildMemberScopeWhere(user)] },
    select: {
      id: true, memberNumber: true, fullNameEn: true, fullNameBn: true, status: true, mobileNumber: true,
      termDeposits: { where: { status: { in: ["ACTIVE"] } }, select: { id: true, accountNumber: true, paidInstallmentsCount: true, principalDeposited: true, lienLockedAmount: true, productConfigId: true } },
      fdrAccounts: { where: { status: "ACTIVE", lienLockedForLoan: false }, select: { id: true, accountNumber: true, principalAmount: true } },
      loans: { where: { lifecycleStatus: { in: ["PENDING_APPROVAL", "APPROVED", "ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] } }, select: { accountNumber: true, lifecycleStatus: true, principalOutstanding: true } },
    },
  });
  if (!member) throw new HttpError(404, "MEMBER_NOT_FOUND", "No member with that number.");
  const cap = await pledgeCapacity(prisma, member.id);
  const pendingShare = sum(cap.pending.map((p) => p.pledgedShareAmount));
  const pendingSavings = sum(cap.pending.map((p) => p.pledgedSavingsAmt));
  const products = await prisma.schemeProductConfig.findMany({ where: { id: { in: member.termDeposits.map((t) => t.productConfigId).filter((x): x is string => !!x) } }, select: { id: true, maxLoanPercentage: true, loanEligibleAfterMos: true } });
  const productBy = new Map(products.map((p) => [p.id, p]));
  const funded = await fundedFdrIds(prisma, member.fdrAccounts.map((f) => f.id));
  return {
    member: { id: member.id, memberNumber: member.memberNumber, fullNameEn: member.fullNameEn, fullNameBn: member.fullNameBn, status: member.status, mobileNumber: member.mobileNumber },
    share: cap.share ? { accountNumber: cap.share.accountNumber, available: Decimal.max(ZERO, cap.share.available.minus(pendingShare)).toFixed(2) } : null,
    savings: cap.savings ? { accountNumber: cap.savings.accountNumber, available: Decimal.max(ZERO, cap.savings.available.minus(pendingSavings)).toFixed(2) } : null,
    termDeposits: member.termDeposits.map((t) => {
      const p = t.productConfigId ? productBy.get(t.productConfigId) : undefined;
      const minPaid = p?.loanEligibleAfterMos ?? LOAN_RULES.mssMinPaidInstallments;
      const pct = money(p?.maxLoanPercentage ?? LOAN_RULES.mssDefaultMaxPercent);
      return { id: t.id, accountNumber: t.accountNumber, paidInstallments: t.paidInstallmentsCount, eligible: t.paidInstallmentsCount >= minPaid && money(t.lienLockedAmount).isZero(), maxLoan: round2(money(t.principalDeposited).mul(pct).div(100)).toFixed(2) };
    }),
    fdrs: member.fdrAccounts.filter((f) => funded.has(f.id)).map((f) => ({ id: f.id, accountNumber: f.accountNumber, maxLoan: round2(money(f.principalAmount).mul(LOAN_RULES.fdrMaxPercent).div(100)).toFixed(2) })),
    openLoans: member.loans.map((l) => ({ accountNumber: l.accountNumber, lifecycleStatus: l.lifecycleStatus, principalOutstanding: money(l.principalOutstanding).toFixed(2) })),
  };
}

async function fundedFdrIds(db: Db, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.subLedgerTransaction.groupBy({ by: ["referenceAccountId", "transactionType"], where: { referenceAccountId: { in: ids }, transactionType: { in: ["FDR_OPEN_DEPOSIT", "REVERSAL"] } }, _count: true });
  const net = new Map<string, number>();
  for (const r of rows) net.set(r.referenceAccountId, (net.get(r.referenceAccountId) ?? 0) + (r.transactionType === "REVERSAL" ? -r._count : r._count));
  return new Set([...net].filter(([, n]) => n > 0).map(([id]) => id));
}

async function holidayChecker(db: Db) {
  const rows = await db.holidayCalendar.findMany({ where: { isFriday: false }, select: { holidayDate: true } });
  return makeHolidayChecker(rows.map((r) => r.holidayDate));
}

// ─────────────────────────────────────────────────────────────────────────────
// Application
// ─────────────────────────────────────────────────────────────────────────────

interface Pledge { memberId: string; name: string; phone: string; nid: string | null; address: string; share: Decimal; savings: Decimal; relationship: string }

/** Validates product rules and collateral; returns the pledge rows to store. Throws 422 with a specific code. */
async function validateApplication(db: Db, input: ApplyLoanInput, borrower: { id: string; memberNumber: string }) {
  const principal = money(input.principal);
  const rate = money(input.interestRate);
  if (principal.lt(1000)) throw unprocessable("LOAN_MIN_PRINCIPAL", "Loan principal must be at least 1,000.00.");
  if (rate.gt(30)) throw unprocessable("INVALID_RATE", "Interest rate must not exceed 30%.");
  const pledges: Pledge[] = [];

  const addPledge = async (memberId: string, share: Decimal, savings: Decimal, relationship: string) => {
    if (share.isZero() && savings.isZero()) return;
    const m = await db.member.findUnique({ where: { id: memberId }, select: { id: true, memberNumber: true, fullNameEn: true, mobileNumber: true, nidOrBirthCertNo: true, presentAddress: true, status: true } });
    if (!m) throw new HttpError(404, "GUARANTOR_NOT_FOUND", "Guarantor not found.");
    if (m.status !== "ACTIVE") throw unprocessable("GUARANTOR_NOT_ACTIVE", `Member ${m.memberNumber} is not active.`);
    const cap = await pledgeCapacity(db, m.id);
    const pendingShare = sum(cap.pending.map((p) => p.pledgedShareAmount));
    const pendingSavings = sum(cap.pending.map((p) => p.pledgedSavingsAmt));
    if (share.gt(0) && (!cap.share || share.gt(cap.share.available.minus(pendingShare)))) throw unprocessable("PLEDGE_EXCEEDS_AVAILABLE", `${m.memberNumber}: share pledge exceeds the unencumbered share balance.`);
    if (savings.gt(0) && (!cap.savings || savings.gt(cap.savings.available.minus(pendingSavings)))) throw unprocessable("PLEDGE_EXCEEDS_AVAILABLE", `${m.memberNumber}: savings pledge exceeds the unencumbered savings balance.`);
    pledges.push({ memberId: m.id, name: m.fullNameEn, phone: m.mobileNumber, nid: m.nidOrBirthCertNo, address: m.presentAddress, share, savings, relationship });
  };

  switch (input.loanType) {
    case "GENERAL_LOAN": {
      const share = await db.shareAccount.findUnique({ where: { memberId: borrower.id }, select: { totalBalance: true } });
      if (!share || money(share.totalBalance).lt(round2(principal.mul(LOAN_RULES.minShareRatio)))) {
        throw unprocessable("SHARE_RATIO", `Share balance must be at least ${round2(principal.mul(LOAN_RULES.minShareRatio)).toFixed(2)} (10% of the loan).`);
      }
      if (input.guarantors.length === 0) throw unprocessable("GUARANTOR_REQUIRED", "A general loan needs at least one guarantor.");
      const seen = new Set<string>();
      for (const g of input.guarantors) {
        if (g.memberId === borrower.id) throw unprocessable("SELF_GUARANTOR", "The borrower cannot be their own guarantor; use the own-pledge fields.");
        if (seen.has(g.memberId)) throw unprocessable("DUPLICATE_GUARANTOR", "Each guarantor can be listed once.");
        seen.add(g.memberId);
      }
      await addPledge(borrower.id, money(input.ownPledgeShare), money(input.ownPledgeSavings), "SELF");
      for (const g of input.guarantors) await addPledge(g.memberId, money(g.pledgedShare), money(g.pledgedSavings), g.relationship || "Guarantor");
      if (!input.guarantors.some((g) => money(g.pledgedShare).plus(money(g.pledgedSavings)).gt(0))) throw unprocessable("GUARANTOR_REQUIRED", "At least one guarantor must pledge share or savings.");
      const covered = sum(pledges.flatMap((p) => [p.share, p.savings]));
      if (covered.lt(principal)) throw unprocessable("COVERAGE_SHORT", `Pledges cover ${covered.toFixed(2)}; the loan needs 100% (${principal.toFixed(2)}).`);
      break;
    }
    case "MSS_BACKED_LOAN": {
      if (!input.backedByTermDepositId) throw unprocessable("BACKING_REQUIRED", "Choose the MSS / CESS account backing this loan.");
      const t = await db.termDepositAccount.findUnique({ where: { id: input.backedByTermDepositId } });
      if (!t || t.memberId !== borrower.id) throw unprocessable("BACKING_REQUIRED", "That scheme account does not belong to the borrower.");
      const product = t.productConfigId ? await db.schemeProductConfig.findUnique({ where: { id: t.productConfigId } }) : null;
      const minPaid = product?.loanEligibleAfterMos ?? LOAN_RULES.mssMinPaidInstallments;
      if (t.status !== "ACTIVE" || t.paidInstallmentsCount < minPaid) throw unprocessable("MSS_NOT_ELIGIBLE", `${t.accountNumber} needs at least ${minPaid} paid installments (has ${t.paidInstallmentsCount}).`);
      if (money(t.lienLockedAmount).gt(0)) throw unprocessable("LIEN_LOCKED", `${t.accountNumber} already backs a loan.`);
      const max = round2(money(t.principalDeposited).mul(money(product?.maxLoanPercentage ?? LOAN_RULES.mssDefaultMaxPercent)).div(100));
      if (principal.gt(max)) throw unprocessable("EXCEEDS_LIMIT", `Maximum against ${t.accountNumber} is ${max.toFixed(2)}.`);
      break;
    }
    case "FDR_BACKED_LOAN": {
      if (!input.backedByFdrId) throw unprocessable("BACKING_REQUIRED", "Choose the FDR backing this loan.");
      const f = await db.fdrAccount.findUnique({ where: { id: input.backedByFdrId } });
      if (!f || f.memberId !== borrower.id) throw unprocessable("BACKING_REQUIRED", "That FDR does not belong to the borrower.");
      if (f.status !== "ACTIVE" || f.lienLockedForLoan) throw unprocessable("LIEN_LOCKED", `${f.accountNumber} is not available as collateral.`);
      if (!(await fundedFdrIds(db, [f.id])).has(f.id)) throw unprocessable("FDR_NOT_FUNDED", `${f.accountNumber} deposit has not been received.`);
      const max = round2(money(f.principalAmount).mul(LOAN_RULES.fdrMaxPercent).div(100));
      if (principal.gt(max)) throw unprocessable("EXCEEDS_LIMIT", `Maximum against ${f.accountNumber} is ${max.toFixed(2)} (90%).`);
      if (input.tenureMonths > f.tenureMonths) throw unprocessable("TENURE_EXCEEDS_FDR", "Loan tenure cannot exceed the FDR tenure.");
      break;
    }
    case "EMERGENCY_LOAN": {
      if (principal.gt(LOAN_RULES.emergencyMaxPrincipal)) throw unprocessable("EXCEEDS_LIMIT", `Emergency loans are capped at ${LOAN_RULES.emergencyMaxPrincipal.toFixed(2)}.`);
      if (input.tenureMonths < LOAN_RULES.emergencyTenure[0] || input.tenureMonths > LOAN_RULES.emergencyTenure[1]) throw unprocessable("INVALID_TENURE", "Emergency loan tenure is 3–12 months.");
      break;
    }
  }
  return pledges;
}

export async function applyForLoan(user: SessionUser, input: ApplyLoanInput, meta: Meta = {}) {
  return prisma.$transaction(async (tx) => {
    const borrower = await tx.member.findFirst({ where: { AND: [{ id: input.memberId }, buildMemberScopeWhere(user)] }, select: { id: true, memberNumber: true, status: true } });
    if (!borrower) throw new HttpError(404, "MEMBER_NOT_FOUND", "Member not found.");
    if (borrower.status !== "ACTIVE") throw unprocessable("MEMBER_NOT_ACTIVE", `Member ${borrower.memberNumber} is not active.`);
    await tx.$queryRawUnsafe(`SELECT id FROM "Member" WHERE id = $1 FOR UPDATE`, borrower.id);
    const pledges = await validateApplication(tx, input, borrower);

    // Indicative schedule for the application; regenerated from the real date at disbursement.
    const preview = generateLoanSchedule({ principal: input.principal, annualRatePercent: input.interestRate, installments: input.tenureMonths, method: input.interestMethod, disbursementDate: businessToday(), isHoliday: await holidayChecker(tx) });
    const prefix = input.loanType === "FDR_BACKED_LOAN" ? "FDRLN" : "LN";
    let seq = (await tx.loanAccount.count({ where: { memberId: borrower.id, accountNumber: { startsWith: `${prefix}-` } } })) + 1;
    while (await tx.loanAccount.findUnique({ where: { accountNumber: `${prefix}-${borrower.memberNumber}-${String(seq).padStart(2, "0")}` }, select: { id: true } })) seq++;
    const accountNumber = `${prefix}-${borrower.memberNumber}-${String(seq).padStart(2, "0")}`;
    const own = pledges.find((p) => p.relationship === "SELF");

    const loan = await tx.loanAccount.create({
      data: {
        memberId: borrower.id,
        accountNumber,
        loanType: input.loanType as LoanType,
        backedByFdrId: input.loanType === "FDR_BACKED_LOAN" ? input.backedByFdrId : null,
        backedByTermDepositId: input.loanType === "MSS_BACKED_LOAN" ? input.backedByTermDepositId : null,
        principalApproved: toDbMoney(input.principal),
        principalDisbursed: "0.00",
        principalOutstanding: "0.00",
        blockedSavingsLinkAmt: toDbMoney(own ? own.share.plus(own.savings) : ZERO),
        interestRate: money(input.interestRate).toFixed(2),
        interestMethod: input.interestMethod,
        totalExpectedInterest: toDbMoney(preview.totalInterest),
        tenureMonths: input.tenureMonths,
        totalInstallments: input.tenureMonths,
        monthlyInstallmentAmt: toDbMoney(preview.installmentAmount),
        applicationDate: businessToday(),
        lifecycleStatus: "PENDING_APPROVAL",
        purpose: input.purpose,
        guarantors: {
          create: pledges.map((p) => ({
            guarantorMemberId: p.memberId, guarantorName: p.name, guarantorPhone: p.phone, guarantorNid: p.nid, guarantorAddress: p.address, relationship: p.relationship,
            pledgedShareAmount: toDbMoney(p.share), pledgedSavingsAmt: toDbMoney(p.savings), isLienActive: false,
          })),
        },
      },
    });
    await writeAudit(tx, {
      actor: user, action: "LOAN_APPLIED", entityType: "LoanAccount", entityId: loan.id,
      after: { accountNumber, loanType: input.loanType, principal: money(input.principal).toFixed(2), rate: input.interestRate, tenure: input.tenureMonths, pledges: pledges.map((p) => ({ memberId: p.memberId, share: p.share.toFixed(2), savings: p.savings.toFixed(2), relationship: p.relationship })) },
      ...meta,
    });
    return { id: loan.id, accountNumber, installment: preview.installmentAmount.toFixed(2), totalInterest: preview.totalInterest.toFixed(2) };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Approval
// ─────────────────────────────────────────────────────────────────────────────

export async function decideLoan(user: SessionUser, loanId: string, decision: { approve: boolean; reason?: string }, meta: Meta = {}) {
  return prisma.$transaction(async (tx) => {
    await lockAccountForUpdate(tx, "LoanAccount", loanId);
    const loan = await tx.loanAccount.findUniqueOrThrow({ where: { id: loanId } });
    if (loan.lifecycleStatus !== "PENDING_APPROVAL") throw conflict(loan.lifecycleStatus, decision.approve ? "approved" : "rejected");
    if (!decision.approve && (!decision.reason || decision.reason.trim().length < 3)) throw unprocessable("REASON_REQUIRED", "Give a reason for rejecting the application.");
    const updated = await tx.loanAccount.update({
      where: { id: loanId },
      data: decision.approve
        ? { lifecycleStatus: "APPROVED", approvedAt: new Date(), approvedById: user.id }
        : { lifecycleStatus: "REJECTED", rejectionReason: decision.reason!.trim().slice(0, 500), status: "CLOSED" },
    });
    await writeAudit(tx, { actor: user, action: decision.approve ? "LOAN_APPROVED" : "LOAN_REJECTED", entityType: "LoanAccount", entityId: loanId, before: { lifecycleStatus: loan.lifecycleStatus }, after: { lifecycleStatus: updated.lifecycleStatus, reason: decision.reason ?? null }, ...meta });
    return { id: loanId, lifecycleStatus: updated.lifecycleStatus };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Disbursement
// ─────────────────────────────────────────────────────────────────────────────

export async function disburseLoan(user: SessionUser, loanId: string, input: z.infer<typeof disburseSchema>, meta: Meta = {}) {
  const prior = await prisma.paymentVoucher.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) return { voucherNumber: prior.voucherNumber, net: money(prior.amount).toFixed(2), replay: true };
  const date = toDateOnly(input.disbursementDate);
  if (date > businessToday()) throw unprocessable("FUTURE_DATE", "Disbursement date cannot be in the future.");
  if (input.paymentMode !== "CASH" && !input.chequeOrRefNo) throw unprocessable("REFERENCE_REQUIRED", "Enter the cheque / transfer reference.");

  return prisma.$transaction(
    async (tx) => {
      const settings = await beginPosting(tx, date);
      await lockAccountForUpdate(tx, "LoanAccount", loanId);
      const loan = await tx.loanAccount.findUniqueOrThrow({ where: { id: loanId }, include: { guarantors: true, member: { select: { id: true, memberNumber: true, fullNameEn: true, status: true } } } });
      if (loan.lifecycleStatus !== "APPROVED") throw conflict(loan.lifecycleStatus, "disbursed");
      if (loan.member.status !== "ACTIVE") throw unprocessable("MEMBER_NOT_ACTIVE", "The borrower is no longer active.");
      if (date < loan.applicationDate) throw unprocessable("DATE_BEFORE_APPLICATION", "Disbursement cannot be dated before the application.");
      const principal = money(loan.principalApproved);
      const fdrLoan = loan.loanType === "FDR_BACKED_LOAN";
      const lppf = input.lppfAmount !== undefined ? money(input.lppfAmount) : fdrLoan ? ZERO : round2(principal.mul(LOAN_RULES.defaultLppfPercent).div(100));
      const formFee = money(input.loanFormFee);
      const net = principal.minus(lppf).minus(formFee);
      if (net.lte(0)) throw unprocessable("DEDUCTIONS_TOO_LARGE", "Deductions exceed the loan principal.");

      // Lock liens (re-checking availability under row locks).
      const pledges = loan.guarantors.filter((g) => !g.isLienActive && !g.releasedAt);
      for (const g of [...pledges].sort((a, b) => (a.guarantorMemberId ?? "").localeCompare(b.guarantorMemberId ?? ""))) {
        if (!g.guarantorMemberId) continue;
        const share = money(g.pledgedShareAmount);
        const savings = money(g.pledgedSavingsAmt);
        if (share.gt(0)) {
          const acc = await tx.shareAccount.findUnique({ where: { memberId: g.guarantorMemberId }, select: { id: true } });
          if (!acc) throw unprocessable("PLEDGE_EXCEEDS_AVAILABLE", `${g.guarantorName}: no share account.`);
          await lockAccountForUpdate(tx, "ShareAccount", acc.id);
          const fresh = await tx.shareAccount.findUniqueOrThrow({ where: { id: acc.id } });
          if (money(fresh.totalBalance).minus(money(fresh.lienLockedAmount)).lt(share)) throw unprocessable("PLEDGE_EXCEEDS_AVAILABLE", `${g.guarantorName}: share balance no longer covers the pledge.`);
          await tx.shareAccount.update({ where: { id: acc.id }, data: { lienLockedAmount: toDbMoney(money(fresh.lienLockedAmount).plus(share)) } });
        }
        if (savings.gt(0)) {
          const acc = await tx.savingsAccount.findFirst({ where: { memberId: g.guarantorMemberId, status: { not: "CLOSED" } }, orderBy: { openedDate: "asc" }, select: { id: true } });
          if (!acc) throw unprocessable("PLEDGE_EXCEEDS_AVAILABLE", `${g.guarantorName}: no savings account.`);
          await lockAccountForUpdate(tx, "SavingsAccount", acc.id);
          const fresh = await tx.savingsAccount.findUniqueOrThrow({ where: { id: acc.id } });
          if (money(fresh.currentBalance).minus(money(fresh.lienLockedAmount)).lt(savings)) throw unprocessable("PLEDGE_EXCEEDS_AVAILABLE", `${g.guarantorName}: savings balance no longer covers the pledge.`);
          await tx.savingsAccount.update({ where: { id: acc.id }, data: { lienLockedAmount: toDbMoney(money(fresh.lienLockedAmount).plus(savings)) } });
        }
        await tx.loanGuarantor.update({ where: { id: g.id }, data: { isLienActive: true } });
      }
      if (loan.loanType === "GENERAL_LOAN") {
        const covered = sum(pledges.flatMap((g) => [money(g.pledgedShareAmount), money(g.pledgedSavingsAmt)]));
        if (covered.lt(principal)) throw unprocessable("COVERAGE_SHORT", "Pledges no longer cover 100% of the loan.");
      }
      if (loan.backedByFdrId) {
        await lockAccountForUpdate(tx, "FdrAccount", loan.backedByFdrId);
        const f = await tx.fdrAccount.findUniqueOrThrow({ where: { id: loan.backedByFdrId } });
        if (f.status !== "ACTIVE" || f.lienLockedForLoan) throw unprocessable("LIEN_LOCKED", `${f.accountNumber} is no longer available as collateral.`);
        await tx.fdrAccount.update({ where: { id: f.id }, data: { lienLockedForLoan: true, status: "LIEN_LOCKED" } });
      }
      if (loan.backedByTermDepositId) {
        await lockAccountForUpdate(tx, "TermDepositAccount", loan.backedByTermDepositId);
        const t = await tx.termDepositAccount.findUniqueOrThrow({ where: { id: loan.backedByTermDepositId } });
        if (t.status !== "ACTIVE" || money(t.lienLockedAmount).gt(0)) throw unprocessable("LIEN_LOCKED", `${t.accountNumber} is no longer available as collateral.`);
        await tx.termDepositAccount.update({ where: { id: t.id }, data: { lienLockedAmount: toDbMoney(principal) } });
      }

      const schedule = generateLoanSchedule({ principal, annualRatePercent: loan.interestRate, installments: loan.tenureMonths, method: loan.interestMethod, disbursementDate: date, isHoliday: await holidayChecker(tx) });
      await tx.loanRepaymentSchedule.createMany({
        data: schedule.rows.map((r) => ({
          loanAccountId: loan.id, installmentNo: r.installmentNo, billingYear: r.billingYear, billingMonth: r.billingMonth, dueDate: r.dueDate,
          principalDue: toDbMoney(r.principalDue), interestDue: toDbMoney(r.interestDue), totalDue: toDbMoney(r.totalDue),
        })),
      });

      const voucherId = randomUUID();
      const voucherNumber = `PV-${settings.nextVoucherNumber}`;
      await tx.systemSetting.update({ where: { id: "default" }, data: { nextVoucherNumber: { increment: 1 } } });
      const receivableGl = fdrLoan ? "1045" : "1040";
      const cashGl = paymentModeGl(input.paymentMode);
      const journal = await postJournalEntryInsideTx(tx, {
        entryDate: date,
        referenceType: "PAYMENT_VOUCHER",
        referenceId: voucherId,
        narration: `LOAN_DISBURSEMENT ${voucherNumber} — ${loan.accountNumber} ${loan.member.fullNameEn} (${loan.member.memberNumber})`,
        createdById: user.id,
        lines: [
          { glAccountCode: receivableGl, debit: principal, memberId: loan.memberId, subAccountNo: loan.accountNumber },
          { glAccountCode: cashGl, credit: net, memberId: loan.memberId },
          { glAccountCode: "2050", credit: lppf, memberId: loan.memberId, subAccountNo: loan.accountNumber, lineNarration: "LPPF deducted at disbursement" },
          { glAccountCode: "4050", credit: formFee, memberId: loan.memberId, lineNarration: "Loan form fee deducted at disbursement" },
        ],
      });
      const words = amountInWords(net);
      await tx.paymentVoucher.create({
        data: {
          id: voucherId, idempotencyKey: input.idempotencyKey, voucherNumber, voucherDate: date, voucherType: "LOAN_DISBURSEMENT", memberId: loan.memberId, targetAccountId: loan.id,
          payeeName: loan.member.fullNameEn, amount: toDbMoney(net), amountInWordsEn: words.en, amountInWordsBn: words.bn, paymentMode: input.paymentMode, chequeOrRefNo: input.chequeOrRefNo || null,
          narration: `${loan.accountNumber}: principal ${principal.toFixed(2)} − LPPF ${lppf.toFixed(2)} − form fee ${formFee.toFixed(2)}`,
          debitGlCode: receivableGl, creditGlCode: cashGl, preparedById: user.id, approvedById: loan.approvedById, journalEntryId: journal.id,
        },
      });
      const sub = { voucherNo: voucherNumber, memberId: loan.memberId, referenceAccountType: "LOAN" as const, referenceAccountId: loan.id, referenceAccountNo: loan.accountNumber, paymentMethod: input.paymentMode, externalTrxId: input.chequeOrRefNo ?? null, collectedOrPreparedBy: user.id, journalEntryId: journal.id };
      await postSubLedgerTx(tx, { ...sub, transactionType: "LOAN_DISBURSEMENT", debitAmount: principal, balanceAfter: principal, remarks: loan.purpose });
      if (lppf.gt(0)) await postSubLedgerTx(tx, { ...sub, transactionType: "LPPF_CONTRIBUTION", creditAmount: lppf, balanceAfter: principal, remarks: "Deducted at disbursement" });

      const last = schedule.rows[schedule.rows.length - 1]!;
      await tx.loanAccount.update({
        where: { id: loan.id },
        data: {
          principalDisbursed: toDbMoney(principal), principalOutstanding: toDbMoney(principal), upfrontFeeDeducted: toDbMoney(formFee),
          lppfContributionPaid: toDbMoney(money(loan.lppfContributionPaid).plus(lppf)), totalExpectedInterest: toDbMoney(schedule.totalInterest),
          monthlyInstallmentAmt: toDbMoney(schedule.installmentAmount), disbursementDate: date, maturityDate: last.dueDate, lifecycleStatus: "ACTIVE", status: "ACTIVE",
        },
      });
      await writeAudit(tx, {
        actor: user, action: "LOAN_DISBURSED", entityType: "LoanAccount", entityId: loan.id,
        after: { voucherNumber, principal: principal.toFixed(2), net: net.toFixed(2), lppf: lppf.toFixed(2), formFee: formFee.toFixed(2), installments: schedule.rows.length, emi: schedule.installmentAmount.toFixed(2), firstDue: isoDate(schedule.rows[0]!.dueDate) },
        ...meta,
      });
      return { voucherNumber, net: net.toFixed(2), replay: false };
    },
    { timeout: 30_000 },
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// LPPF death / disability write-off (Dr 2050, Cr 1040)
// ─────────────────────────────────────────────────────────────────────────────

export async function lppfClaim(user: SessionUser, loanId: string, input: z.infer<typeof lppfClaimSchema>, meta: Meta = {}) {
  const prior = await prisma.paymentVoucher.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) return { voucherNumber: prior.voucherNumber, writtenOff: money(prior.amount).toFixed(2), replay: true };
  await verifyStepUp(user, input.pin, { allowPassword: false, entityType: "LoanAccount", entityId: loanId, ...meta });
  const date = businessToday();
  return prisma.$transaction(async (tx) => {
    const settings = await beginPosting(tx, date);
    await lockAccountForUpdate(tx, "LoanAccount", loanId);
    const loan = await tx.loanAccount.findUniqueOrThrow({ where: { id: loanId }, include: { member: { select: { status: true, fullNameEn: true, memberNumber: true } } } });
    if (!["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"].includes(loan.lifecycleStatus)) throw conflict(loan.lifecycleStatus, "written off");
    if (loan.loanType === "FDR_BACKED_LOAN") throw unprocessable("LPPF_NOT_APPLICABLE", "FDR-backed loans are settled against the FDR, not LPPF.");
    if (input.reason === "DEATH" && loan.member.status !== "DECEASED") throw unprocessable("MEMBER_NOT_DECEASED", "Mark the member as deceased before a death claim.");
    const outstanding = money(loan.principalOutstanding);
    if (outstanding.lte(0)) throw unprocessable("NOTHING_OUTSTANDING", "This loan has no outstanding principal.");
    const reserve = money((await tx.glAccount.findUniqueOrThrow({ where: { code: "2050" } })).currentBalance);
    if (reserve.lt(outstanding)) throw unprocessable("LPPF_RESERVE_INSUFFICIENT", `LPPF reserve (${reserve.toFixed(2)}) cannot cover ${outstanding.toFixed(2)}.`);

    const voucherId = randomUUID();
    const voucherNumber = `PV-${settings.nextVoucherNumber}`;
    await tx.systemSetting.update({ where: { id: "default" }, data: { nextVoucherNumber: { increment: 1 } } });
    const journal = await postJournalEntryInsideTx(tx, {
      entryDate: date, referenceType: "PAYMENT_VOUCHER", referenceId: voucherId, createdById: user.id,
      narration: `LPPF_CLAIM_SETTLEMENT ${voucherNumber} — ${loan.accountNumber} (${input.reason}): ${input.narration}`,
      lines: [
        { glAccountCode: "2050", debit: outstanding, memberId: loan.memberId, subAccountNo: loan.accountNumber },
        { glAccountCode: "1040", credit: outstanding, memberId: loan.memberId, subAccountNo: loan.accountNumber },
      ],
    });
    const words = amountInWords(outstanding);
    await tx.paymentVoucher.create({
      data: {
        id: voucherId, idempotencyKey: input.idempotencyKey, voucherNumber, voucherDate: date, voucherType: "LPPF_CLAIM_SETTLEMENT", memberId: loan.memberId, targetAccountId: loan.id,
        payeeName: loan.member.fullNameEn, amount: toDbMoney(outstanding), amountInWordsEn: words.en, amountInWordsBn: words.bn, paymentMode: "CASH",
        narration: `${input.reason}: ${input.narration}`, debitGlCode: "2050", creditGlCode: "1040", preparedById: user.id, approvedById: user.id, journalEntryId: journal.id,
      },
    });
    await postSubLedgerTx(tx, {
      voucherNo: voucherNumber, transactionType: "LPPF_WRITE_OFF", memberId: loan.memberId, referenceAccountType: "LOAN", referenceAccountId: loan.id, referenceAccountNo: loan.accountNumber,
      creditAmount: outstanding, balanceAfter: ZERO, collectedOrPreparedBy: user.id, journalEntryId: journal.id, remarks: `LPPF ${input.reason.toLowerCase()} claim`,
    });
    await tx.loanRepaymentSchedule.updateMany({ where: { loanAccountId: loan.id, isPaid: false }, data: { status: "WAIVED" } });
    await tx.loanAccount.update({
      where: { id: loan.id },
      data: { principalOutstanding: "0.00", lifecycleStatus: "SETTLED", status: "CLOSED", settledDate: date, consecutiveMissedCount: 0, unpaidLoanFine: "0.00" },
    });
    await setLoanLiens(tx, loan, false);
    await writeAudit(tx, { actor: user, action: "LPPF_CLAIM_SETTLED", entityType: "LoanAccount", entityId: loan.id, after: { voucherNumber, reason: input.reason, writtenOff: outstanding.toFixed(2) }, ...meta });
    return { voucherNumber, writtenOff: outstanding.toFixed(2), replay: false };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Read models
// ─────────────────────────────────────────────────────────────────────────────

export async function listLoans(user: SessionUser, status?: ContractLifecycleStatus[]) {
  return prisma.loanAccount.findMany({
    where: { AND: [status ? { lifecycleStatus: { in: status } } : {}, { member: buildMemberScopeWhere(user) }] },
    orderBy: [{ applicationDate: "desc" }, { accountNumber: "asc" }],
    take: 300,
    select: {
      id: true, accountNumber: true, loanType: true, lifecycleStatus: true, principalApproved: true, principalOutstanding: true, interestRate: true, tenureMonths: true,
      applicationDate: true, disbursementDate: true, consecutiveMissedCount: true, monthlyInstallmentAmt: true,
      member: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true } },
    },
  });
}

export async function getLoan(user: SessionUser, id: string) {
  const loan = await prisma.loanAccount.findFirst({
    where: { id, member: buildMemberScopeWhere(user) },
    include: {
      member: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true, status: true } },
      guarantors: { include: { guarantorMember: { select: { memberNumber: true } } }, orderBy: { createdAt: "asc" } },
      repaymentSchedule: { orderBy: { installmentNo: "asc" } },
      backedByFdr: { select: { accountNumber: true } },
      backedByTermDeposit: { select: { accountNumber: true } },
    },
  });
  if (!loan) throw new HttpError(404, "LOAN_NOT_FOUND", "Loan not found.");
  return loan;
}



/**
 * Data for the তাগিদ পত্র (Defaulter Notice Letter, ui spec §5.3.4): overdue principal, interest
 * and fines on installments past due, guarantors for CC, and a 15-day settlement deadline.
 * Available once the loan is DEFAULTER or has ≥ SystemSetting.defaulterMonthsThreshold missed months.
 */
export async function getDefaulterNotice(user: SessionUser, id: string) {
  const loan = await prisma.loanAccount.findFirst({
    where: { id, member: buildMemberScopeWhere(user) },
    include: {
      member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true, fatherOrHusbandName: true, presentAddress: true, mobileNumber: true } },
      guarantors: { where: { OR: [{ relationship: null }, { relationship: { not: "SELF" } }] }, select: { guarantorName: true, guarantorPhone: true, guarantorAddress: true }, orderBy: { createdAt: "asc" } },
      repaymentSchedule: { orderBy: { installmentNo: "asc" } },
    },
  });
  if (!loan) throw new HttpError(404, "LOAN_NOT_FOUND", "Loan not found.");
  const { defaulterMonthsThreshold } = await prisma.systemSetting.findUniqueOrThrow({ where: { id: "default" }, select: { defaulterMonthsThreshold: true } });
  const today = businessToday();
  const overdue = loan.repaymentSchedule.filter((r) => !r.isPaid && r.status !== "WAIVED" && r.dueDate < today);
  const principal = sum(overdue.map((r) => Decimal.max(ZERO, money(r.principalDue).minus(money(r.principalPaid)))));
  const interest = sum(overdue.map((r) => Decimal.max(ZERO, money(r.interestDue).minus(money(r.interestPaid)))));
  const fine = money(loan.unpaidLoanFine);
  const total = principal.plus(interest).plus(fine);
  return {
    eligible: loan.lifecycleStatus === "DEFAULTER" || loan.consecutiveMissedCount >= defaulterMonthsThreshold,
    accountNumber: loan.accountNumber,
    lifecycleStatus: loan.lifecycleStatus,
    missedMonths: loan.consecutiveMissedCount,
    principalOutstanding: money(loan.principalOutstanding).toFixed(2),
    disbursementDate: loan.disbursementDate ? isoDate(loan.disbursementDate) : null,
    oldestDueDate: overdue[0] ? isoDate(overdue[0].dueDate) : null,
    overduePrincipal: principal.toFixed(2),
    overdueInterest: interest.toFixed(2),
    unpaidFine: fine.toFixed(2),
    totalDue: total.toFixed(2),
    totalInWords: amountInWords(total),
    issueDate: isoDate(today),
    deadline: isoDate(new Date(today.getTime() + 15 * 86_400_000)),
    member: loan.member,
    guarantors: loan.guarantors,
  };
}
