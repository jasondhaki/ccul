/**
 * Payment vouchers (docs/workflows_and_api_specification.md §5.4): member withdrawals/encashments
 * (specimen-signature gated) and office expense / bank contra entries. One prisma.$transaction each,
 * same lock order as receipts (SystemSetting → JV number → accounts).
 */
import { randomUUID } from "node:crypto";
import { Prisma, type PaymentMode, type SystemSetting, type VoucherType } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { normalizeBengaliDigits } from "@/lib/formatters";
import { businessToday, fdrInterest, savingsMaxWithdrawable, termPrematureEncashment, toDateOnly } from "@/lib/interest-calculator";
import { Decimal, money, percentToRate, round2, toDbMoney, ZERO } from "@/lib/money";
import { amountInWords } from "@/lib/number-to-words";
import { buildMemberScopeWhere, HttpError } from "@/lib/rbac";
import { paymentModeGl } from "@/lib/receipt-codes";
import { applySavingsDailyDelta, beginPosting, lockAccountForUpdate, postJournalEntryInsideTx, postSubLedgerTx, type JournalLineInput, type Tx } from "@/modules/ledger/service";
import type { SessionUser } from "@/types/auth";

export const VOUCHER_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT"] as const;
export const VOUCHER_FORM_TYPES = ["SAVINGS_WITHDRAWAL", "SHARE_REFUND", "TERM_MATURITY_PAYOUT", "FDR_ENCASHMENT", "OFFICE_EXPENSE", "BANK_CONTRA"] as const;
export const MEMBER_VOUCHER_TYPES: readonly VoucherType[] = ["SAVINGS_WITHDRAWAL", "SHARE_REFUND", "TERM_MATURITY_PAYOUT", "FDR_ENCASHMENT"];
export const EXPENSE_GL_CODES = ["5040", "5050", "5060", "5070", "5080", "5090"] as const;
const PAYMENT_MODES = ["CASH", "BANK_TRANSFER", "CHEQUE", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"] as const;

const amountString = z.preprocess(
  (v) => (typeof v === "string" ? normalizeBengaliDigits(v).trim() : v),
  z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, "validation.invalidAmount"),
);

export const createVoucherSchema = z
  .object({
    idempotencyKey: z.uuid(),
    voucherType: z.enum(VOUCHER_FORM_TYPES),
    voucherDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.invalidDate"),
    memberId: z.string().min(1).max(64).optional(),
    targetAccountId: z.string().min(1).max(64).optional(),
    amount: amountString,
    paymentMode: z.enum(PAYMENT_MODES).default("CASH"),
    chequeOrRefNo: z.string().trim().max(60).optional(),
    payeeName: z.string().trim().max(120).optional(),
    narration: z.string().trim().min(3, "validation.required").max(500),
    expenseGlCode: z.enum(EXPENSE_GL_CODES).optional(),
    contraDirection: z.enum(["CASH_TO_BANK", "BANK_TO_CASH"]).optional(),
    signatureVerified: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    const member = MEMBER_VOUCHER_TYPES.includes(v.voucherType);
    if (member && (!v.memberId || !v.targetAccountId)) ctx.addIssue({ code: "custom", path: ["targetAccountId"], message: "validation.required" });
    if (member && v.signatureVerified !== true) ctx.addIssue({ code: "custom", path: ["signatureVerified"], message: "validation.signatureNotVerified" });
    if (v.voucherType === "OFFICE_EXPENSE" && !v.expenseGlCode) ctx.addIssue({ code: "custom", path: ["expenseGlCode"], message: "validation.required" });
    if (v.voucherType === "OFFICE_EXPENSE" && !v.payeeName) ctx.addIssue({ code: "custom", path: ["payeeName"], message: "validation.required" });
    if (v.voucherType === "BANK_CONTRA" && !v.contraDirection) ctx.addIssue({ code: "custom", path: ["contraDirection"], message: "validation.required" });
    if (v.paymentMode !== "CASH" && v.voucherType !== "BANK_CONTRA" && !v.chequeOrRefNo) ctx.addIssue({ code: "custom", path: ["chequeOrRefNo"], message: "validation.required" });
  });
export type CreateVoucherInput = z.infer<typeof createVoucherSchema>;

const unprocessable = (code: string, message: string) => new HttpError(422, code, message);

// ─────────────────────────────────────────────────────────────────────────────
// Payout quotes (shared by the preview UI and the posting transaction)
// ─────────────────────────────────────────────────────────────────────────────

export interface PayoutQuote {
  principal: Decimal;
  /** Interest/bonus expense recognised now (negative = interest already paid out is clawed back). */
  interest: Decimal;
  /** Unpaid late fine deducted from the payout. */
  fine: Decimal;
  payout: Decimal;
  rule: string;
}

type Db = Tx | typeof prisma;
type Settings = Pick<SystemSetting, "generalSavingsAnnualRate">;

/** MSS/CESS closure: full maturity amount when every installment is paid, else the premature rule. */
export async function quoteTermPayout(db: Db, accountId: string, settings: Settings): Promise<PayoutQuote> {
  const acc = await db.termDepositAccount.findUniqueOrThrow({ where: { id: accountId } });
  if (acc.status === "CLOSED" || acc.status === "MATURED") throw unprocessable("ACCOUNT_CLOSED", `${acc.accountNumber} is already closed.`);
  if (money(acc.lienLockedAmount).gt(0)) throw unprocessable("LIEN_LOCKED", `${acc.accountNumber} is lien-locked against a loan.`);
  const principal = money(acc.principalDeposited);
  const fine = money(acc.unpaidLateFine);
  if (acc.paidInstallmentsCount >= acc.totalInstallments) {
    const maturity = money(acc.expectedMaturityAmount);
    return { principal, interest: maturity.minus(principal), fine, payout: maturity.minus(fine), rule: "MATURED" };
  }
  const q = termPrematureEncashment({
    monthlyInstallment: acc.monthlyInstallment,
    paidInstallments: acc.paidInstallmentsCount,
    totalInstallments: acc.totalInstallments,
    principalDeposited: acc.principalDeposited,
    unpaidLateFine: acc.unpaidLateFine,
    generalSavingsRatePercent: settings.generalSavingsAnnualRate,
  });
  return { principal, interest: q.interest, fine, payout: q.payout, rule: q.rule };
}

/**
 * FDR encashment. At/after maturity: contract interest less what was already paid out.
 * Premature (not specified in the domain rules — mirrors the MSS premature rule): no interest under
 * 12 completed months, otherwise simple interest at the general savings rate for completed months.
 */
export async function quoteFdrPayout(db: Db, accountId: string, onDate: Date, settings: Settings): Promise<PayoutQuote> {
  const fdr = await db.fdrAccount.findUniqueOrThrow({ where: { id: accountId } });
  if (fdr.status === "CLOSED") throw unprocessable("ACCOUNT_CLOSED", `${fdr.accountNumber} is already closed.`);
  if (fdr.lienLockedForLoan || fdr.status === "LIEN_LOCKED") throw unprocessable("LIEN_LOCKED", `${fdr.accountNumber} is lien-locked against an FDR-backed loan.`);
  const funded = await db.subLedgerTransaction.count({ where: { referenceAccountId: fdr.id, transactionType: "FDR_OPEN_DEPOSIT" } });
  const reversed = await db.subLedgerTransaction.count({ where: { referenceAccountId: fdr.id, transactionType: "REVERSAL" } });
  if (funded - reversed <= 0) throw unprocessable("FDR_NOT_FUNDED", `${fdr.accountNumber} has no posted deposit.`);
  const principal = money(fdr.principalAmount);
  const paidOut = money(fdr.interestPaidOut);
  let earned: Decimal;
  let rule: string;
  if (onDate >= fdr.maturityDate) {
    earned = fdrInterest({ principal, annualRatePercent: fdr.interestRate, tenureMonths: fdr.tenureMonths, payoutMode: fdr.payoutMode }).totalInterest;
    rule = "MATURED";
  } else {
    const start = fdr.startDate;
    let months = (onDate.getUTCFullYear() - start.getUTCFullYear()) * 12 + (onDate.getUTCMonth() - start.getUTCMonth());
    if (onDate.getUTCDate() < start.getUTCDate()) months -= 1;
    months = Math.max(0, months);
    earned = months < 12 ? ZERO : round2(principal.mul(percentToRate(settings.generalSavingsAnnualRate)).div(12).mul(months));
    rule = months < 12 ? "PREMATURE_NO_INTEREST_UNDER_12" : "PREMATURE_GENERAL_SAVINGS_RATE";
  }
  const interest = earned.minus(paidOut);
  return { principal, interest, fine: ZERO, payout: principal.plus(interest), rule };
}

// ─────────────────────────────────────────────────────────────────────────────
// Posting
// ─────────────────────────────────────────────────────────────────────────────

const voucherInclude = {
  member: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true } },
  preparedBy: { select: { fullNameEn: true } },
} satisfies Prisma.PaymentVoucherInclude;

async function postVoucherInsideTx(tx: Tx, user: SessionUser, input: CreateVoucherInput, meta: { ipAddress?: string | null; userAgent?: string | null }) {
  const date = toDateOnly(input.voucherDate);
  if (date > businessToday()) throw unprocessable("FUTURE_DATE", "Voucher date cannot be in the future.");
  const settings = await beginPosting(tx, date);
  const amount = money(input.amount);
  if (amount.lte(0)) throw unprocessable("ZERO_AMOUNT", "Amount must be greater than zero.");
  const voucherId = randomUUID();
  const voucherNumber = `PV-${settings.nextVoucherNumber}`;
  await tx.systemSetting.update({ where: { id: "default" }, data: { nextVoucherNumber: { increment: 1 } } });
  const mode: PaymentMode = input.paymentMode;
  const cashGl = paymentModeGl(mode);

  let member: { id: string; memberNumber: string; fullNameEn: string } | null = null;
  if (input.memberId) {
    member = await tx.member.findFirst({ where: { AND: [{ id: input.memberId }, buildMemberScopeWhere(user)] }, select: { id: true, memberNumber: true, fullNameEn: true } });
    if (!member) throw new HttpError(404, "MEMBER_NOT_FOUND", "Member not found.");
  }

  let lines: JournalLineInput[];
  let debitGl: string;
  let creditGl = cashGl;
  // Sub-ledger row written after the journal exists.
  let subLedger: ((journalEntryId: string) => Promise<unknown>) | null = null;
  const base = (accType: "SHARE" | "SAVINGS" | "TERM_DEPOSIT" | "FDR", accId: string, accNo: string) => ({
    voucherNo: voucherNumber, memberId: member!.id, referenceAccountType: accType, referenceAccountId: accId, referenceAccountNo: accNo,
    paymentMethod: mode, externalTrxId: input.chequeOrRefNo ?? null, collectedOrPreparedBy: user.id, remarks: input.narration,
  });
  const owned = (memberId: string) => {
    if (memberId !== member!.id) throw unprocessable("ACCOUNT_MEMBER_MISMATCH", "That account does not belong to this member.");
  };

  switch (input.voucherType) {
    case "SAVINGS_WITHDRAWAL": {
      const id = input.targetAccountId!;
      await lockAccountForUpdate(tx, "SavingsAccount", id);
      const acc = await tx.savingsAccount.findUniqueOrThrow({ where: { id } });
      owned(acc.memberId);
      if (acc.status === "CLOSED") throw unprocessable("ACCOUNT_CLOSED", `${acc.accountNumber} is closed.`);
      const max = savingsMaxWithdrawable({ currentBalance: acc.currentBalance, lienLockedAmount: acc.lienLockedAmount, unpaidDepositFine: acc.unpaidDepositFine });
      if (amount.gt(max)) throw unprocessable("INSUFFICIENT_BALANCE", `Maximum withdrawable from ${acc.accountNumber} is ${max.toFixed(2)}.`);
      const balance = money(acc.currentBalance).minus(amount);
      await tx.savingsAccount.update({ where: { id }, data: { currentBalance: toDbMoney(balance) } });
      await applySavingsDailyDelta(tx, id, date, amount.neg(), balance);
      debitGl = "2020";
      lines = [{ glAccountCode: "2020", debit: amount, memberId: member!.id, subAccountNo: acc.accountNumber }, { glAccountCode: cashGl, credit: amount, memberId: member!.id }];
      subLedger = (jv) => postSubLedgerTx(tx, { ...base("SAVINGS", id, acc.accountNumber), transactionType: "SAVINGS_WITHDRAWAL", debitAmount: amount, balanceAfter: balance, journalEntryId: jv });
      break;
    }
    case "SHARE_REFUND": {
      const id = input.targetAccountId!;
      await lockAccountForUpdate(tx, "ShareAccount", id);
      const acc = await tx.shareAccount.findUniqueOrThrow({ where: { id } });
      owned(acc.memberId);
      if (money(acc.lienLockedAmount).gt(0)) throw unprocessable("LIEN_LOCKED", `${acc.accountNumber} has ${money(acc.lienLockedAmount).toFixed(2)} lien-locked.`);
      const [loans, guarantees] = await Promise.all([
        tx.loanAccount.count({ where: { memberId: member!.id, lifecycleStatus: { in: ["APPROVED", "ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] } } }),
        tx.loanGuarantor.count({ where: { guarantorMemberId: member!.id, isLienActive: true } }),
      ]);
      if (loans > 0 || guarantees > 0) throw unprocessable("ACTIVE_LOAN_OR_GUARANTEE", "Shares cannot be refunded while the member has an active loan or guarantee.");
      if (amount.gt(money(acc.totalBalance))) throw unprocessable("INSUFFICIENT_BALANCE", `Share balance is ${money(acc.totalBalance).toFixed(2)}.`);
      const balance = money(acc.totalBalance).minus(amount);
      await tx.shareAccount.update({ where: { id }, data: { totalBalance: toDbMoney(balance), totalShares: balance.div(money(settings.shareUnitValue)).floor().toNumber() } });
      debitGl = "2010";
      lines = [{ glAccountCode: "2010", debit: amount, memberId: member!.id, subAccountNo: acc.accountNumber }, { glAccountCode: cashGl, credit: amount, memberId: member!.id }];
      subLedger = (jv) => postSubLedgerTx(tx, { ...base("SHARE", id, acc.accountNumber), transactionType: "SHARE_REFUND", debitAmount: amount, balanceAfter: balance, journalEntryId: jv });
      break;
    }
    case "TERM_MATURITY_PAYOUT": {
      const id = input.targetAccountId!;
      await lockAccountForUpdate(tx, "TermDepositAccount", id);
      const acc = await tx.termDepositAccount.findUniqueOrThrow({ where: { id } });
      owned(acc.memberId);
      const q = await quoteTermPayout(tx, id, settings);
      if (!amount.eq(q.payout)) throw unprocessable("AMOUNT_MISMATCH", `Payout must be ${q.payout.toFixed(2)} (${q.rule}).`);
      await tx.termDepositAccount.update({
        where: { id },
        data: { status: "CLOSED", closedDate: date, unpaidLateFine: "0.00" },
      });
      const [liabGl, expGl] = acc.schemeType === "CHILD_EDUCATION_SAVINGS" ? ["2035", "5025"] : ["2030", "5020"];
      debitGl = liabGl;
      lines = [
        { glAccountCode: liabGl, debit: q.principal, memberId: member!.id, subAccountNo: acc.accountNumber },
        q.interest.gte(0) ? { glAccountCode: expGl, debit: q.interest, memberId: member!.id, subAccountNo: acc.accountNumber } : { glAccountCode: expGl, credit: q.interest.neg() },
        { glAccountCode: "4040", credit: q.fine, memberId: member!.id, subAccountNo: acc.accountNumber, lineNarration: "Late fine deducted from payout" },
        { glAccountCode: cashGl, credit: q.payout, memberId: member!.id },
      ];
      subLedger = (jv) => postSubLedgerTx(tx, { ...base("TERM_DEPOSIT", id, acc.accountNumber), transactionType: "TERM_MATURITY_PAYOUT", debitAmount: q.principal, balanceAfter: ZERO, journalEntryId: jv, remarks: `${input.narration} (${q.rule}; payout ${q.payout.toFixed(2)})` });
      break;
    }
    case "FDR_ENCASHMENT": {
      const id = input.targetAccountId!;
      await lockAccountForUpdate(tx, "FdrAccount", id);
      const fdr = await tx.fdrAccount.findUniqueOrThrow({ where: { id } });
      owned(fdr.memberId);
      const q = await quoteFdrPayout(tx, id, date, settings);
      if (!amount.eq(q.payout)) throw unprocessable("AMOUNT_MISMATCH", `Payout must be ${q.payout.toFixed(2)} (${q.rule}).`);
      await tx.fdrAccount.update({
        where: { id },
        data: { status: "CLOSED", closedDate: date, interestPaidOut: toDbMoney(money(fdr.interestPaidOut).plus(q.interest)) },
      });
      debitGl = "2040";
      lines = [
        { glAccountCode: "2040", debit: q.principal, memberId: member!.id, subAccountNo: fdr.accountNumber },
        q.interest.gte(0) ? { glAccountCode: "5030", debit: q.interest, memberId: member!.id, subAccountNo: fdr.accountNumber } : { glAccountCode: "5030", credit: q.interest.neg(), lineNarration: "Interest paid out in excess of premature entitlement" },
        { glAccountCode: cashGl, credit: q.payout, memberId: member!.id },
      ];
      subLedger = (jv) => postSubLedgerTx(tx, { ...base("FDR", id, fdr.accountNumber), transactionType: "FDR_ENCASHMENT", debitAmount: q.principal, balanceAfter: ZERO, journalEntryId: jv, remarks: `${input.narration} (${q.rule}; payout ${q.payout.toFixed(2)})` });
      break;
    }
    case "OFFICE_EXPENSE": {
      debitGl = input.expenseGlCode!;
      lines = [{ glAccountCode: debitGl, debit: amount, lineNarration: input.narration }, { glAccountCode: cashGl, credit: amount }];
      break;
    }
    case "BANK_CONTRA": {
      const toBank = input.contraDirection === "CASH_TO_BANK";
      debitGl = toBank ? "1020" : "1010";
      creditGl = toBank ? "1010" : "1020";
      lines = [{ glAccountCode: debitGl, debit: amount }, { glAccountCode: creditGl, credit: amount }];
      break;
    }
  }

  const journal = await postJournalEntryInsideTx(tx, {
    entryDate: date,
    referenceType: "PAYMENT_VOUCHER",
    referenceId: voucherId,
    narration: `${input.voucherType} ${voucherNumber} — ${input.narration}`,
    createdById: user.id,
    lines,
  });
  await subLedger?.(journal.id);

  const words = amountInWords(amount);
  const approver = user.role === "SUPER_ADMIN" || user.role === "MANAGER" ? user.id : null;
  await tx.paymentVoucher.create({
    data: {
      id: voucherId,
      idempotencyKey: input.idempotencyKey,
      voucherNumber,
      voucherDate: date,
      voucherType: input.voucherType,
      memberId: member?.id ?? null,
      targetAccountId: input.targetAccountId ?? null,
      payeeName: input.payeeName || member?.fullNameEn || (input.voucherType === "BANK_CONTRA" ? "Bank contra" : "—"),
      amount: toDbMoney(amount),
      amountInWordsEn: words.en,
      amountInWordsBn: words.bn,
      paymentMode: mode,
      chequeOrRefNo: input.chequeOrRefNo || null,
      narration: input.narration,
      debitGlCode: debitGl,
      creditGlCode: creditGl,
      preparedById: user.id,
      approvedById: approver,
      journalEntryId: journal.id,
    },
  });
  await writeAudit(tx, {
    actor: user,
    action: "CREATE_VOUCHER",
    entityType: "PaymentVoucher",
    entityId: voucherId,
    after: { voucherNumber, voucherType: input.voucherType, amount: amount.toFixed(2), memberNumber: member?.memberNumber, targetAccountId: input.targetAccountId, signatureVerified: input.signatureVerified ?? null },
    ...meta,
  });
  return tx.paymentVoucher.findUniqueOrThrow({ where: { id: voucherId }, include: voucherInclude });
}

/** POST /api/vouchers — idempotent like receipts. */
export async function createVoucher(user: SessionUser, input: CreateVoucherInput, meta: { ipAddress?: string | null; userAgent?: string | null } = {}) {
  const replay = () => prisma.paymentVoucher.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: voucherInclude });
  const prior = await replay();
  if (prior) return { voucher: prior, replay: true };
  try {
    return { voucher: await prisma.$transaction((tx) => postVoucherInsideTx(tx, user, input, meta), { timeout: 20_000 }), replay: false };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && String(err.meta?.target ?? "").includes("idempotencyKey")) {
      const raced = await replay();
      if (raced) return { voucher: raced, replay: true };
    }
    throw err;
  }
}

export async function listVouchers(from: Date, to: Date) {
  return prisma.paymentVoucher.findMany({
    where: { voucherDate: { gte: from, lte: to } },
    orderBy: [{ voucherDate: "desc" }, { createdAt: "desc" }],
    take: 500,
    include: voucherInclude,
  });
}

/** Withdrawal/encashment context for a member: accounts with the exact amount each voucher type allows. */
export async function getVoucherMemberContext(user: SessionUser, memberNumber: string) {
  const member = await prisma.member.findFirst({
    where: { AND: [{ memberNumber: memberNumber.trim().replace(/^CMCCUL:M:/i, "") }, buildMemberScopeWhere(user)] },
    select: {
      id: true, memberNumber: true, fullNameEn: true, fullNameBn: true, photoUrl: true, signatureUrl: true, status: true,
      shareAccount: { select: { id: true, accountNumber: true, totalBalance: true, lienLockedAmount: true } },
      savingsAccounts: { where: { status: { not: "CLOSED" } }, select: { id: true, accountNumber: true, currentBalance: true, lienLockedAmount: true, unpaidDepositFine: true } },
      termDeposits: { where: { status: { notIn: ["CLOSED", "MATURED"] } }, select: { id: true, accountNumber: true, schemeType: true } },
      fdrAccounts: { where: { status: { not: "CLOSED" } }, select: { id: true, accountNumber: true } },
    },
  });
  if (!member) throw new HttpError(404, "MEMBER_NOT_FOUND", "No member with that number.");
  const settings = await prisma.systemSetting.findUniqueOrThrow({ where: { id: "default" } });
  const today = businessToday();
  const quote = async (fn: () => Promise<PayoutQuote>) => {
    try {
      const q = await fn();
      return { payout: q.payout.toFixed(2), principal: q.principal.toFixed(2), interest: q.interest.toFixed(2), fine: q.fine.toFixed(2), rule: q.rule, blocked: null as string | null };
    } catch (err) {
      if (err instanceof HttpError) return { payout: "0.00", principal: "0.00", interest: "0.00", fine: "0.00", rule: "", blocked: err.code };
      throw err;
    }
  };
  const [activeLoans, activeGuarantees] = await Promise.all([
    prisma.loanAccount.count({ where: { memberId: member.id, lifecycleStatus: { in: ["APPROVED", "ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] } } }),
    prisma.loanGuarantor.count({ where: { guarantorMemberId: member.id, isLienActive: true } }),
  ]);
  const sh = member.shareAccount;
  return {
    member: { id: member.id, memberNumber: member.memberNumber, fullNameEn: member.fullNameEn, fullNameBn: member.fullNameBn, photoUrl: member.photoUrl, signatureUrl: member.signatureUrl, status: member.status },
    share: sh
      ? {
          id: sh.id, accountNumber: sh.accountNumber, balance: money(sh.totalBalance).toFixed(2), lien: money(sh.lienLockedAmount).toFixed(2),
          blocked: money(sh.lienLockedAmount).gt(0) ? "LIEN_LOCKED" : activeLoans + activeGuarantees > 0 ? "ACTIVE_LOAN_OR_GUARANTEE" : null,
        }
      : null,
    savings: member.savingsAccounts.map((s) => ({
      id: s.id, accountNumber: s.accountNumber, balance: money(s.currentBalance).toFixed(2), lien: money(s.lienLockedAmount).toFixed(2),
      maxWithdrawable: savingsMaxWithdrawable({ currentBalance: s.currentBalance, lienLockedAmount: s.lienLockedAmount, unpaidDepositFine: s.unpaidDepositFine }).toFixed(2),
    })),
    terms: await Promise.all(member.termDeposits.map(async (t) => ({ id: t.id, accountNumber: t.accountNumber, schemeType: t.schemeType, ...(await quote(() => quoteTermPayout(prisma, t.id, settings))) }))),
    fdrs: await Promise.all(member.fdrAccounts.map(async (f) => ({ id: f.id, accountNumber: f.accountNumber, ...(await quote(() => quoteFdrPayout(prisma, f.id, today, settings))) }))),
  };
}
export type VoucherMemberContext = Awaited<ReturnType<typeof getVoucherMemberContext>>;

