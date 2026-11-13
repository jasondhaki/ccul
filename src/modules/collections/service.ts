/**
 * The 15-code collection receipt processor (docs/workflows_and_api_specification.md §2.1, §3, §4, §5.3).
 * postCollectionReceiptInsideTx is the single engine used by the counter terminal and (Phase 6) by
 * Field Officer batch commits. Every sub-ledger mutation is written as applyLine(…, sign) so that a
 * reversal is the exact inverse of the original posting (sign = -1).
 */
import { randomUUID } from "node:crypto";
import { Prisma, type ContractLifecycleStatus, type PaymentMode, type ScheduleRowStatus } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { normalizeBengaliDigits } from "@/lib/formatters";
import { translate, type TranslationKey } from "@/lib/i18n";
import { businessToday, toDateOnly } from "@/lib/interest-calculator";
import { Decimal, money, sum, toDbMoney, ZERO } from "@/lib/money";
import { amountInWords } from "@/lib/number-to-words";
import { buildReceiptScopeWhere, HttpError } from "@/lib/rbac";
import { paymentModeGl, RECEIPT_CODE_LIST, resolveReceiptLine, type ReceiptTarget } from "@/lib/receipt-codes";
import { verifyStepUp } from "@/lib/step-up";
import {
  applySavingsDailyDelta,
  beginPosting,
  lockAccountForUpdate,
  postJournalEntryInsideTx,
  postSubLedgerTx,
  reverseJournalEntryInsideTx,
  type SubLedgerInput,
  type Tx,
} from "@/modules/ledger/service";
import { queueCreditAlerts } from "@/modules/notifications/credit-alerts";
import type { SessionUser } from "@/types/auth";
import { allocateWaterfall } from "./waterfall";

export const RECEIPT_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "TELLER"] as const;
export const REVERSAL_ROLES = ["SUPER_ADMIN", "MANAGER"] as const;
export const PAYMENT_MODES = ["CASH", "BANK_TRANSFER", "CHEQUE", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"] as const;

export const amountString = z.preprocess(
  (v) => (typeof v === "string" ? normalizeBengaliDigits(v).trim() : v),
  z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, "validation.invalidAmount"),
);

export const createReceiptSchema = z
  .object({
    idempotencyKey: z.uuid(),
    memberId: z.string().min(1).max(64),
    receiptDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.invalidDate"),
    manualReceiptNumber: z.string().trim().regex(/^[A-Za-z0-9-]{1,20}$/).optional(),
    paymentMode: z.enum(PAYMENT_MODES),
    bankOrMfsReference: z.string().trim().max(60).optional(),
    remarks: z.string().trim().max(500).optional(),
    lineItems: z
      .array(
        z.object({
          rowCode: z.enum(RECEIPT_CODE_LIST),
          subTypeKey: z.string().min(1).max(40),
          accountNumber: z.string().trim().max(40).optional(),
          targetSubAccountId: z.string().max(64).optional(),
          customNote: z.string().trim().max(200).optional(),
          amount: amountString,
        }),
      )
      .min(1)
      .max(40),
    expectedTotalAmount: amountString,
  })
  .refine((r) => r.paymentMode === "CASH" || !!r.bankOrMfsReference, { path: ["bankOrMfsReference"], message: "validation.required" });
export type CreateReceiptInput = z.infer<typeof createReceiptSchema>;

export const reverseReceiptSchema = z.object({
  reason: z.string().trim().min(5, "validation.required").max(500),
  pin: z.string().min(1).max(200),
});

const unprocessable = (code: string, message: string) => new HttpError(422, code, message);

// ─────────────────────────────────────────────────────────────────────────────
// Target sub-account resolution
// ─────────────────────────────────────────────────────────────────────────────

type AccountKind = "SHARE" | "SAVINGS" | "TERM_DEPOSIT" | "FDR" | "LOAN" | "LEASE";

const KIND_OF: Record<ReceiptTarget, AccountKind | null> = {
  SHARE: "SHARE",
  SHARE_FINE: "SHARE",
  SAVINGS: "SAVINGS",
  SAVINGS_FINE: "SAVINGS",
  TERM_DEPOSIT: "TERM_DEPOSIT",
  TERM_DEPOSIT_FINE: "TERM_DEPOSIT",
  FDR_DEPOSIT: "FDR",
  LOAN_PRINCIPAL: "LOAN",
  LOAN_INTEREST: "LOAN",
  LOAN_LPPF: "LOAN",
  LOAN_FINE: "LOAN",
  FDR_LOAN_PRINCIPAL: "LOAN",
  FDR_LOAN_INTEREST: "LOAN",
  LEASE_PRINCIPAL: "LEASE",
  LEASE_PROFIT: "LEASE",
  LEASE_BUYOUT: "LEASE",
  NONE: null,
};

async function candidates(tx: Tx, kind: AccountKind, memberId: string): Promise<{ id: string; accountNumber: string }[]> {
  switch (kind) {
    case "SHARE":
      return tx.shareAccount.findMany({ where: { memberId }, select: { id: true, accountNumber: true } });
    case "SAVINGS":
      return tx.savingsAccount.findMany({ where: { memberId, status: { not: "CLOSED" } }, select: { id: true, accountNumber: true } });
    case "TERM_DEPOSIT":
      return tx.termDepositAccount.findMany({ where: { memberId, status: { notIn: ["CLOSED", "MATURED"] } }, select: { id: true, accountNumber: true } });
    case "FDR":
      return tx.fdrAccount.findMany({ where: { memberId, status: { not: "CLOSED" } }, select: { id: true, accountNumber: true } });
    case "LOAN":
      return tx.loanAccount.findMany({
        where: { memberId, lifecycleStatus: { in: ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] } },
        select: { id: true, accountNumber: true },
      });
    case "LEASE": {
      const rows = await tx.leaseAccount.findMany({
        // Settled leases stay selectable until ownership transfers, for the buyout fee.
        where: { memberId, lifecycleStatus: { notIn: ["REJECTED", "REPOSSESSED"] }, ownershipStatus: "SAMITI_OWNED" },
        select: { id: true, leaseNumber: true },
      });
      return rows.map((r) => ({ id: r.id, accountNumber: r.leaseNumber }));
    }
  }
}

/** Finds the member's sub-account for a receipt line by id, then account number, then the member's only candidate. */
async function resolveTarget(
  tx: Tx,
  memberId: string,
  target: ReceiptTarget,
  line: { targetSubAccountId?: string; accountNumber?: string; rowCode: string },
): Promise<{ id: string; accountNumber: string } | null> {
  const kind = KIND_OF[target];
  if (!kind) {
    if (line.targetSubAccountId) throw unprocessable("UNEXPECTED_TARGET", `Code ${line.rowCode} is not posted to a member sub-account.`);
    return null;
  }
  let list = await candidates(tx, kind, memberId);
  if (line.targetSubAccountId || line.accountNumber) {
    // Look up beyond the "open" candidates too so reversals of settled accounts still resolve.
    const where = line.targetSubAccountId ? { id: line.targetSubAccountId, memberId } : null;
    const byNo = line.accountNumber ?? "";
    const found =
      kind === "SHARE" ? await tx.shareAccount.findFirst({ where: where ?? { accountNumber: byNo, memberId }, select: { id: true, accountNumber: true } })
      : kind === "SAVINGS" ? await tx.savingsAccount.findFirst({ where: where ?? { accountNumber: byNo, memberId }, select: { id: true, accountNumber: true } })
      : kind === "TERM_DEPOSIT" ? await tx.termDepositAccount.findFirst({ where: where ?? { accountNumber: byNo, memberId }, select: { id: true, accountNumber: true } })
      : kind === "FDR" ? await tx.fdrAccount.findFirst({ where: where ?? { accountNumber: byNo, memberId }, select: { id: true, accountNumber: true } })
      : kind === "LOAN" ? await tx.loanAccount.findFirst({ where: where ?? { accountNumber: byNo, memberId }, select: { id: true, accountNumber: true } })
      : await tx.leaseAccount
          .findFirst({ where: where ?? { leaseNumber: byNo, memberId }, select: { id: true, leaseNumber: true } })
          .then((r) => (r ? { id: r.id, accountNumber: r.leaseNumber } : null));
    list = found ? [found] : [];
    if (!found) throw unprocessable("ACCOUNT_MEMBER_MISMATCH", `Code ${line.rowCode}: account does not belong to this member.`);
  }
  if (list.length !== 1) throw unprocessable("TARGET_ACCOUNT_REQUIRED", `Code ${line.rowCode}: choose which account (হিসাব নং) to credit.`);
  return list[0]!;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-ledger line application (sign = +1 post, -1 reverse)
// ─────────────────────────────────────────────────────────────────────────────

interface LineCtx {
  receiptId: string;
  receiptNo: string;
  journalEntryId: string;
  date: Date;
  today: Date;
  mode: PaymentMode;
  reference: string | null;
  actorId: string;
  memberId: string;
  batchId: string | null;
  defaulterThreshold: number;
  shareUnit: Decimal;
}

export interface PostedLine {
  rowCode: string;
  subTypeKey: string;
  target: ReceiptTarget;
  targetId: string | null;
  accountNumber: string | null;
  amount: Decimal;
}

const OPEN_LOAN: ContractLifecycleStatus[] = ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"];

function rowStatus(paidInFull: boolean, anyPaid: boolean, dueDate: Date, today: Date): ScheduleRowStatus {
  if (paidInFull) return "PAID";
  if (anyPaid) return "PARTIAL";
  return dueDate < today ? "OVERDUE" : "PENDING";
}

function subLedger(c: LineCtx, sign: 1 | -1, base: Pick<SubLedgerInput, "transactionType" | "referenceAccountType" | "referenceAccountId" | "referenceAccountNo" | "rowCode" | "balanceAfter" | "remarks">, amount: Decimal) {
  return {
    ...base,
    transactionType: sign > 0 ? base.transactionType : ("REVERSAL" as const),
    voucherNo: c.receiptNo,
    memberId: c.memberId,
    creditAmount: sign > 0 ? amount : ZERO,
    debitAmount: sign > 0 ? ZERO : amount,
    paymentMethod: c.mode,
    externalTrxId: c.reference,
    collectedOrPreparedBy: c.actorId,
    reconciliationBatchId: c.batchId,
    journalEntryId: c.journalEntryId,
    remarks: sign > 0 ? base.remarks : `Reversal of receipt #${c.receiptNo}`,
  } satisfies SubLedgerInput;
}

function assertNonNegative(value: Decimal, code: string, message: string) {
  if (value.isNeg()) throw unprocessable(code, message);
}

async function applyLine(tx: Tx, c: LineCtx, line: PostedLine, sign: 1 | -1): Promise<void> {
  const a = line.amount.mul(sign);
  const id = line.targetId;
  const no = line.accountNumber ?? "";
  if (line.target === "NONE") return;
  if (!id) throw new Error(`MISSING_TARGET for ${line.rowCode}`);
  const mismatch = (memberId: string) => {
    if (memberId !== c.memberId) throw unprocessable("ACCOUNT_MEMBER_MISMATCH", `Code ${line.rowCode}: account does not belong to this member.`);
  };

  switch (line.target) {
    case "SHARE":
    case "SHARE_FINE": {
      await lockAccountForUpdate(tx, "ShareAccount", id);
      const acc = await tx.shareAccount.findUniqueOrThrow({ where: { id } });
      mismatch(acc.memberId);
      if (line.target === "SHARE") {
        const balance = money(acc.totalBalance).plus(a);
        if (balance.lt(money(acc.lienLockedAmount))) throw unprocessable("REVERSAL_BLOCKED_BY_LIEN", `${no}: share balance would fall below its lien.`);
        await tx.shareAccount.update({
          where: { id },
          data: {
            totalBalance: toDbMoney(balance),
            totalShares: balance.div(c.shareUnit).floor().toNumber(),
            ...(sign > 0 && (!acc.lastDepositDate || acc.lastDepositDate < c.date) ? { lastDepositDate: c.date } : {}),
          },
        });
        await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: "SHARE_DEPOSIT", referenceAccountType: "SHARE", referenceAccountId: id, referenceAccountNo: acc.accountNumber, rowCode: line.rowCode, balanceAfter: balance, remarks: null }, line.amount));
      } else {
        const unpaid = money(acc.unpaidShareFine).minus(a);
        assertNonNegative(unpaid, "FINE_EXCEEDS_DUE", `${no}: share fine paid exceeds the unpaid fine.`);
        await tx.shareAccount.update({ where: { id }, data: { unpaidShareFine: toDbMoney(unpaid) } });
        await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: "SHARE_FINE_PAID", referenceAccountType: "SHARE", referenceAccountId: id, referenceAccountNo: acc.accountNumber, rowCode: line.rowCode, balanceAfter: unpaid, remarks: null }, line.amount));
      }
      return;
    }

    case "SAVINGS":
    case "SAVINGS_FINE": {
      await lockAccountForUpdate(tx, "SavingsAccount", id);
      const acc = await tx.savingsAccount.findUniqueOrThrow({ where: { id } });
      mismatch(acc.memberId);
      if (sign > 0 && acc.status === "CLOSED") throw unprocessable("ACCOUNT_CLOSED", `${acc.accountNumber} is closed.`);
      if (line.target === "SAVINGS") {
        const balance = money(acc.currentBalance).plus(a);
        if (balance.lt(money(acc.lienLockedAmount))) throw unprocessable("REVERSAL_BLOCKED_BY_LIEN", `${acc.accountNumber}: savings balance would fall below its lien.`);
        await tx.savingsAccount.update({ where: { id }, data: { currentBalance: toDbMoney(balance) } });
        await applySavingsDailyDelta(tx, id, c.date, a, balance);
        await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: "SAVINGS_DEPOSIT", referenceAccountType: "SAVINGS", referenceAccountId: id, referenceAccountNo: acc.accountNumber, rowCode: line.rowCode, balanceAfter: balance, remarks: null }, line.amount));
      } else {
        const unpaid = money(acc.unpaidDepositFine).minus(a);
        assertNonNegative(unpaid, "FINE_EXCEEDS_DUE", `${acc.accountNumber}: fine paid exceeds the unpaid fine.`);
        await tx.savingsAccount.update({ where: { id }, data: { unpaidDepositFine: toDbMoney(unpaid) } });
        await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: "SAVINGS_FINE_PAID", referenceAccountType: "SAVINGS", referenceAccountId: id, referenceAccountNo: acc.accountNumber, rowCode: line.rowCode, balanceAfter: unpaid, remarks: null }, line.amount));
      }
      return;
    }

    case "TERM_DEPOSIT":
    case "TERM_DEPOSIT_FINE": {
      await lockAccountForUpdate(tx, "TermDepositAccount", id);
      const acc = await tx.termDepositAccount.findUniqueOrThrow({ where: { id } });
      mismatch(acc.memberId);
      if (sign > 0 && ["CLOSED", "MATURED"].includes(acc.status)) throw unprocessable("ACCOUNT_CLOSED", `${acc.accountNumber} is ${acc.status.toLowerCase()}.`);
      const scheme = acc.schemeType === "MONTHLY_SAVINGS_SCHEME" ? "MSS_DEPOSIT" : "CESS_DEPOSIT";
      if (line.target === "TERM_DEPOSIT" && line.subTypeKey !== scheme) throw unprocessable("SUBTYPE_ACCOUNT_MISMATCH", `${acc.accountNumber} needs sub-type ${scheme}.`);

      const rows = await tx.termInstallmentSchedule.findMany({ where: { termDepositAccountId: id }, orderBy: [{ dueDate: "asc" }, { installmentNo: "asc" }] });
      const fine = line.target === "TERM_DEPOSIT_FINE";
      const slots = rows.map((r) => (fine ? { due: money(r.fineAssessed), paid: money(r.finePaid) } : { due: money(r.amountDue), paid: money(r.amountPaid) }));
      const { deltas, remainder } = allocateWaterfall(slots, a);
      if (!remainder.isZero()) {
        if (sign < 0) throw new Error(`WATERFALL_REVERSAL_MISMATCH on ${acc.accountNumber}`);
        throw unprocessable(fine ? "FINE_EXCEEDS_DUE" : "OVERPAYMENT", `${acc.accountNumber}: amount exceeds what is due on the installment schedule.`);
      }
      const state = rows.map((r) => ({ ...r }));
      for (const [i, d] of deltas.entries()) {
        if (d.isZero()) continue;
        const r = state[i]!;
        if (fine) {
          r.finePaid = new Prisma.Decimal(toDbMoney(money(r.finePaid).plus(d)));
          await tx.termInstallmentSchedule.update({ where: { id: r.id }, data: { finePaid: r.finePaid } });
        } else {
          const paid = money(r.amountPaid).plus(d);
          const full = paid.gte(money(r.amountDue));
          r.isPaid = full;
          r.amountPaid = new Prisma.Decimal(toDbMoney(paid));
          await tx.termInstallmentSchedule.update({
            where: { id: r.id },
            data: { amountPaid: r.amountPaid, isPaid: full, status: rowStatus(full, paid.gt(0), r.dueDate, c.today), paidDate: full ? (r.paidDate ?? c.date) : null },
          });
        }
      }
      const missed = state.filter((r) => !r.isPaid && r.dueDate < c.today).length;
      const status = missed === 0 && acc.status === "DEFAULTER" ? "ACTIVE" : sign < 0 && missed >= c.defaulterThreshold && acc.status === "ACTIVE" ? "DEFAULTER" : acc.status;
      if (fine) {
        const unpaid = money(acc.unpaidLateFine).minus(a);
        assertNonNegative(unpaid, "FINE_EXCEEDS_DUE", `${acc.accountNumber}: fine paid exceeds the unpaid fine.`);
        await tx.termDepositAccount.update({ where: { id }, data: { unpaidLateFine: toDbMoney(unpaid) } });
        await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: "SAVINGS_FINE_PAID", referenceAccountType: "TERM_DEPOSIT", referenceAccountId: id, referenceAccountNo: acc.accountNumber, rowCode: line.rowCode, balanceAfter: unpaid, remarks: null }, line.amount));
      } else {
        const principal = money(acc.principalDeposited).plus(a);
        await tx.termDepositAccount.update({
          where: { id },
          data: { principalDeposited: toDbMoney(principal), paidInstallmentsCount: state.filter((r) => r.isPaid).length, consecutiveMissedCount: missed, status },
        });
        await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: "TERM_INSTALLMENT_DEPOSIT", referenceAccountType: "TERM_DEPOSIT", referenceAccountId: id, referenceAccountNo: acc.accountNumber, rowCode: line.rowCode, balanceAfter: principal, remarks: null }, line.amount));
      }
      return;
    }

    case "FDR_DEPOSIT": {
      await lockAccountForUpdate(tx, "FdrAccount", id);
      const acc = await tx.fdrAccount.findUniqueOrThrow({ where: { id } });
      mismatch(acc.memberId);
      if (sign > 0) {
        if (acc.status !== "ACTIVE") throw unprocessable("ACCOUNT_CLOSED", `${acc.accountNumber} is not active.`);
        if (!line.amount.eq(money(acc.principalAmount))) throw unprocessable("FDR_AMOUNT_MISMATCH", `${acc.accountNumber}: deposit must equal the FDR principal ${money(acc.principalAmount).toFixed(2)}.`);
        const funded = await tx.receiptLineItem.count({ where: { targetSubAccountId: id, subTypeKey: "FDR_DEPOSIT", receiptId: { not: c.receiptId }, receipt: { status: "POSTED" } } });
        if (funded > 0) throw unprocessable("FDR_ALREADY_FUNDED", `${acc.accountNumber} has already been funded.`);
      }
      await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: "FDR_OPEN_DEPOSIT", referenceAccountType: "FDR", referenceAccountId: id, referenceAccountNo: acc.accountNumber, rowCode: line.rowCode, balanceAfter: sign > 0 ? line.amount : ZERO, remarks: null }, line.amount));
      return;
    }

    case "LOAN_PRINCIPAL":
    case "LOAN_INTEREST":
    case "LOAN_LPPF":
    case "LOAN_FINE":
    case "FDR_LOAN_PRINCIPAL":
    case "FDR_LOAN_INTEREST":
      return applyLoanLine(tx, c, line, sign, a);

    case "LEASE_PRINCIPAL":
    case "LEASE_PROFIT":
    case "LEASE_BUYOUT":
      return applyLeaseLine(tx, c, line, sign, a);
  }
}

async function applyLoanLine(tx: Tx, c: LineCtx, line: PostedLine, sign: 1 | -1, a: Decimal) {
  const id = line.targetId!;
  await lockAccountForUpdate(tx, "LoanAccount", id);
  const loan = await tx.loanAccount.findUniqueOrThrow({ where: { id } });
  if (loan.memberId !== c.memberId) throw unprocessable("ACCOUNT_MEMBER_MISMATCH", `Code ${line.rowCode}: account does not belong to this member.`);
  const isFdrLoan = loan.loanType === "FDR_BACKED_LOAN";
  if ((line.target === "FDR_LOAN_PRINCIPAL" || line.target === "FDR_LOAN_INTEREST") !== isFdrLoan && (line.target !== "LOAN_LPPF" && line.target !== "LOAN_FINE")) {
    throw unprocessable("SUBTYPE_ACCOUNT_MISMATCH", `${loan.accountNumber}: ${isFdrLoan ? "FDR-backed loans are collected on codes 13/14" : "use codes 02/03 for this loan"}.`);
  }
  if (sign > 0 && !OPEN_LOAN.includes(loan.lifecycleStatus) && !(loan.lifecycleStatus === "SETTLED" && line.target !== "LOAN_PRINCIPAL" && line.target !== "FDR_LOAN_PRINCIPAL")) {
    throw unprocessable("LOAN_NOT_ACTIVE", `${loan.accountNumber} is ${loan.lifecycleStatus.toLowerCase()}.`);
  }

  if (line.target === "LOAN_LPPF") {
    const lppf = money(loan.lppfContributionPaid).plus(a);
    assertNonNegative(lppf, "REVERSAL_INVALID", `${loan.accountNumber}: LPPF would go negative.`);
    await tx.loanAccount.update({ where: { id }, data: { lppfContributionPaid: toDbMoney(lppf) } });
    await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: "LPPF_CONTRIBUTION", referenceAccountType: "LOAN", referenceAccountId: id, referenceAccountNo: loan.accountNumber, rowCode: line.rowCode, balanceAfter: money(loan.principalOutstanding), remarks: null }, line.amount));
    return;
  }

  const kind = line.target === "LOAN_FINE" ? "fine" : line.target === "LOAN_INTEREST" || line.target === "FDR_LOAN_INTEREST" ? "interest" : "principal";
  const rows = await tx.loanRepaymentSchedule.findMany({ where: { loanAccountId: id }, orderBy: [{ dueDate: "asc" }, { installmentNo: "asc" }] });
  const slots = rows.map((r) =>
    kind === "fine" ? { due: money(r.fineAssessed), paid: money(r.finePaid) }
    : kind === "interest" ? { due: money(r.interestDue), paid: money(r.interestPaid) }
    : { due: money(r.principalDue), paid: money(r.principalPaid) },
  );
  const { deltas, remainder } = allocateWaterfall(slots, a);
  if (!remainder.isZero()) {
    if (sign < 0) throw new Error(`WATERFALL_REVERSAL_MISMATCH on ${loan.accountNumber}`);
    throw unprocessable(kind === "fine" ? "FINE_EXCEEDS_DUE" : "OVERPAYMENT", `${loan.accountNumber}: amount exceeds the ${kind} due on the repayment schedule.`);
  }
  const state = rows.map((r) => ({ ...r }));
  for (const [i, d] of deltas.entries()) {
    if (d.isZero()) continue;
    const r = state[i]!;
    if (kind === "fine") r.finePaid = new Prisma.Decimal(toDbMoney(money(r.finePaid).plus(d)));
    else if (kind === "interest") r.interestPaid = new Prisma.Decimal(toDbMoney(money(r.interestPaid).plus(d)));
    else r.principalPaid = new Prisma.Decimal(toDbMoney(money(r.principalPaid).plus(d)));
    const full = money(r.principalPaid).gte(money(r.principalDue)) && money(r.interestPaid).gte(money(r.interestDue));
    r.isPaid = full;
    await tx.loanRepaymentSchedule.update({
      where: { id: r.id },
      data: {
        principalPaid: r.principalPaid,
        interestPaid: r.interestPaid,
        finePaid: r.finePaid,
        isPaid: full,
        status: rowStatus(full, money(r.principalPaid).plus(money(r.interestPaid)).gt(0), r.dueDate, c.today),
        paidDate: full ? (r.paidDate ?? c.date) : null,
      },
    });
  }

  const missed = state.filter((r) => !r.isPaid && r.dueDate < c.today).length;
  const outstanding = money(loan.principalOutstanding).minus(kind === "principal" ? a : ZERO);
  const data: Prisma.LoanAccountUpdateInput = { paidInstallmentsCount: state.filter((r) => r.isPaid).length, consecutiveMissedCount: missed };
  let balanceAfter = outstanding;
  if (kind === "principal") {
    data.principalPaid = toDbMoney(money(loan.principalPaid).plus(a));
    data.principalOutstanding = toDbMoney(outstanding);
  } else if (kind === "interest") {
    data.interestPaid = toDbMoney(money(loan.interestPaid).plus(a));
  } else {
    const unpaid = money(loan.unpaidLoanFine).minus(a);
    assertNonNegative(unpaid, "FINE_EXCEEDS_DUE", `${loan.accountNumber}: fine paid exceeds the unpaid fine.`);
    data.unpaidLoanFine = toDbMoney(unpaid);
    data.finePaid = toDbMoney(money(loan.finePaid).plus(a));
    balanceAfter = unpaid;
  }

  if (outstanding.isZero() && loan.lifecycleStatus !== "SETTLED") {
    Object.assign(data, { lifecycleStatus: "SETTLED", status: "CLOSED", settledDate: c.date });
    await setLoanLiens(tx, loan, false);
  } else if (outstanding.gt(0) && loan.lifecycleStatus === "SETTLED" && sign < 0) {
    const lifecycle: ContractLifecycleStatus = missed === 0 ? "ACTIVE" : missed >= c.defaulterThreshold ? "DEFAULTER" : "OVERDUE";
    Object.assign(data, { lifecycleStatus: lifecycle, status: lifecycle === "DEFAULTER" ? "DEFAULTER" : "ACTIVE", settledDate: null });
    await setLoanLiens(tx, loan, true);
  } else if (loan.lifecycleStatus !== "SETTLED") {
    // Cure on payment; on reversal re-derive delinquency so a voided payment cannot leave a false cure.
    const lifecycle: ContractLifecycleStatus =
      missed === 0 && (loan.lifecycleStatus === "OVERDUE" || loan.lifecycleStatus === "DEFAULTER") ? "ACTIVE"
      : sign < 0 && missed > 0 && loan.lifecycleStatus !== "RESTRUCTURED" ? (missed >= c.defaulterThreshold ? "DEFAULTER" : "OVERDUE")
      : loan.lifecycleStatus;
    Object.assign(data, { lifecycleStatus: lifecycle, status: lifecycle === "DEFAULTER" ? "DEFAULTER" : loan.status === "DEFAULTER" ? "ACTIVE" : loan.status });
  }
  await tx.loanAccount.update({ where: { id }, data });

  const txType = kind === "fine" ? "LOAN_FINE_PAID" : kind === "interest" ? "LOAN_INTEREST_PAYMENT" : "LOAN_PRINCIPAL_REPAYMENT";
  await postSubLedgerTx(tx, subLedger(c, sign, { transactionType: txType, referenceAccountType: "LOAN", referenceAccountId: id, referenceAccountNo: loan.accountNumber, rowCode: line.rowCode, balanceAfter, remarks: null }, line.amount));
}

/**
 * Releases (lock=false) or re-locks (lock=true, receipt reversal) every guarantor/own pledge on a loan,
 * plus an FDR or MSS backing lien. Re-lock only touches pledges that settlement released.
 */
export async function setLoanLiens(tx: Tx, loan: { id: string; backedByFdrId: string | null; backedByTermDepositId: string | null; principalApproved: Prisma.Decimal }, lock: boolean) {
  const pledges = await tx.loanGuarantor.findMany({ where: { loanAccountId: loan.id, isLienActive: !lock, ...(lock ? { releasedAt: { not: null } } : {}) } });
  for (const g of pledges) {
    if (g.guarantorMemberId) {
      const dir = lock ? 1 : -1;
      const share = money(g.pledgedShareAmount);
      if (!share.isZero()) {
        const acc = await tx.shareAccount.findUnique({ where: { memberId: g.guarantorMemberId } });
        if (acc) {
          await lockAccountForUpdate(tx, "ShareAccount", acc.id);
          const fresh = await tx.shareAccount.findUniqueOrThrow({ where: { id: acc.id } });
          await tx.shareAccount.update({ where: { id: acc.id }, data: { lienLockedAmount: toDbMoney(Decimal.max(ZERO, money(fresh.lienLockedAmount).plus(share.mul(dir)))) } });
        }
      }
      const savings = money(g.pledgedSavingsAmt);
      if (!savings.isZero()) {
        // ponytail: a pledge does not name the savings account; use the member's oldest one (every member has one GS account today).
        const acc = await tx.savingsAccount.findFirst({ where: { memberId: g.guarantorMemberId }, orderBy: { openedDate: "asc" } });
        if (acc) {
          await lockAccountForUpdate(tx, "SavingsAccount", acc.id);
          const fresh = await tx.savingsAccount.findUniqueOrThrow({ where: { id: acc.id } });
          await tx.savingsAccount.update({ where: { id: acc.id }, data: { lienLockedAmount: toDbMoney(Decimal.max(ZERO, money(fresh.lienLockedAmount).plus(savings.mul(dir)))) } });
        }
      }
    }
    await tx.loanGuarantor.update({ where: { id: g.id }, data: lock ? { isLienActive: true, releasedAt: null } : { isLienActive: false, releasedAt: new Date() } });
  }
  if (loan.backedByFdrId) {
    await lockAccountForUpdate(tx, "FdrAccount", loan.backedByFdrId);
    await tx.fdrAccount.update({ where: { id: loan.backedByFdrId }, data: lock ? { lienLockedForLoan: true, status: "LIEN_LOCKED" } : { lienLockedForLoan: false, status: "ACTIVE" } });
  }
  if (loan.backedByTermDepositId) {
    await lockAccountForUpdate(tx, "TermDepositAccount", loan.backedByTermDepositId);
    const term = await tx.termDepositAccount.findUniqueOrThrow({ where: { id: loan.backedByTermDepositId } });
    const lien = money(term.lienLockedAmount).plus(money(loan.principalApproved).mul(lock ? 1 : -1));
    await tx.termDepositAccount.update({ where: { id: term.id }, data: { lienLockedAmount: toDbMoney(Decimal.max(ZERO, lien)) } });
  }
}

async function applyLeaseLine(tx: Tx, c: LineCtx, line: PostedLine, sign: 1 | -1, a: Decimal) {
  const id = line.targetId!;
  await lockAccountForUpdate(tx, "LeaseAccount", id);
  const lease = await tx.leaseAccount.findUniqueOrThrow({ where: { id } });
  if (lease.memberId !== c.memberId) throw unprocessable("ACCOUNT_MEMBER_MISMATCH", `Code ${line.rowCode}: account does not belong to this member.`);
  const base = { referenceAccountType: "LEASE" as const, referenceAccountId: id, referenceAccountNo: lease.leaseNumber, rowCode: line.rowCode };

  if (line.subTypeKey === "LEASE_BUYOUT") {
    if (sign > 0) {
      if (!money(lease.outstandingBalance).isZero()) throw unprocessable("BUYOUT_BEFORE_RENTALS", `${lease.leaseNumber}: all rentals must be paid before the buyout fee.`);
      if (lease.ownershipStatus !== "SAMITI_OWNED") throw unprocessable("LEASE_NOT_ACTIVE", `${lease.leaseNumber}: ownership has already changed.`);
      if (!line.amount.eq(money(lease.buyoutResidualAmount))) throw unprocessable("BUYOUT_MISMATCH", `${lease.leaseNumber}: buyout fee is ${money(lease.buyoutResidualAmount).toFixed(2)}.`);
      const paid = await tx.receiptLineItem.count({ where: { targetSubAccountId: id, subTypeKey: "LEASE_BUYOUT", receiptId: { not: c.receiptId }, receipt: { status: "POSTED" } } });
      if (paid > 0) throw unprocessable("BUYOUT_ALREADY_PAID", `${lease.leaseNumber}: buyout fee already received.`);
    } else if (lease.ownershipStatus !== "SAMITI_OWNED") {
      throw unprocessable("REVERSAL_BLOCKED", `${lease.leaseNumber}: ownership was already transferred on this buyout.`);
    }
    await postSubLedgerTx(tx, subLedger(c, sign, { ...base, transactionType: "LEASE_RENTAL_PAYMENT", balanceAfter: money(lease.outstandingBalance), remarks: "Buyout / transfer fee" }, line.amount));
    return;
  }

  if (line.subTypeKey === "LEASE_DOWN_PAYMENT") {
    if (sign > 0) {
      if (["REJECTED", "SETTLED", "REPOSSESSED"].includes(lease.lifecycleStatus)) throw unprocessable("LEASE_NOT_ACTIVE", `${lease.leaseNumber} is ${lease.lifecycleStatus.toLowerCase()}.`);
      if (!line.amount.eq(money(lease.downPayment))) throw unprocessable("DOWN_PAYMENT_MISMATCH", `${lease.leaseNumber}: down payment must be ${money(lease.downPayment).toFixed(2)}.`);
      const paid = await tx.receiptLineItem.count({ where: { targetSubAccountId: id, subTypeKey: "LEASE_DOWN_PAYMENT", receiptId: { not: c.receiptId }, receipt: { status: "POSTED" } } });
      if (paid > 0) throw unprocessable("DOWN_PAYMENT_ALREADY_PAID", `${lease.leaseNumber}: down payment already received.`);
    }
    await postSubLedgerTx(tx, subLedger(c, sign, { ...base, transactionType: "LEASE_DOWN_PAYMENT", balanceAfter: money(lease.outstandingBalance), remarks: "Bayna / security deposit" }, line.amount));
    return;
  }

  if (sign > 0 && !OPEN_LOAN.includes(lease.lifecycleStatus)) throw unprocessable("LEASE_NOT_ACTIVE", `${lease.leaseNumber} is ${lease.lifecycleStatus.toLowerCase()}.`);
  const profit = line.target === "LEASE_PROFIT";
  const recovered = money(profit ? lease.profitEarned : lease.principalRecovered).plus(a);
  const cap = money(profit ? lease.totalMarkupProfit : lease.netFinancedAmount);
  if (recovered.gt(cap)) throw unprocessable("OVERPAYMENT", `${lease.leaseNumber}: ${profit ? "profit" : "rental principal"} exceeds the contract amount.`);
  assertNonNegative(recovered, "REVERSAL_INVALID", `${lease.leaseNumber}: recovered amount would go negative.`);

  // ponytail: rental rows track one combined paidAmount, so principal and profit share the same row waterfall.
  const rows = await tx.leaseRentalSchedule.findMany({ where: { leaseAccountId: id }, orderBy: [{ dueDate: "asc" }, { installmentNo: "asc" }] });
  const { deltas, remainder } = allocateWaterfall(rows.map((r) => ({ due: money(r.expectedTotal), paid: money(r.paidAmount) })), a);
  if (!remainder.isZero()) {
    if (sign < 0) throw new Error(`WATERFALL_REVERSAL_MISMATCH on ${lease.leaseNumber}`);
    throw unprocessable("OVERPAYMENT", `${lease.leaseNumber}: amount exceeds the rentals due.`);
  }
  let paidCount = rows.filter((r) => r.status === "PAID").length;
  for (const [i, d] of deltas.entries()) {
    if (d.isZero()) continue;
    const r = rows[i]!;
    const paid = money(r.paidAmount).plus(d);
    const full = paid.gte(money(r.expectedTotal));
    if (full !== (r.status === "PAID")) paidCount += full ? 1 : -1;
    await tx.leaseRentalSchedule.update({
      where: { id: r.id },
      data: { paidAmount: toDbMoney(paid), status: rowStatus(full, paid.gt(0), r.dueDate, c.today), paidAt: full ? (r.paidAt ?? new Date()) : null },
    });
  }
  const totalPaid = money(lease.totalPaid).plus(a);
  const outstanding = money(lease.outstandingBalance).minus(a);
  const lifecycle: ContractLifecycleStatus = outstanding.isZero() ? "SETTLED" : lease.lifecycleStatus === "SETTLED" ? "ACTIVE" : lease.lifecycleStatus;
  await tx.leaseAccount.update({
    where: { id },
    data: {
      totalPaid: toDbMoney(totalPaid),
      outstandingBalance: toDbMoney(outstanding),
      paidRentalsCount: paidCount,
      lifecycleStatus: lifecycle,
      ...(profit ? { profitEarned: toDbMoney(recovered) } : { principalRecovered: toDbMoney(recovered) }),
    },
  });
  await postSubLedgerTx(tx, subLedger(c, sign, { ...base, transactionType: "LEASE_RENTAL_PAYMENT", balanceAfter: outstanding, remarks: profit ? "Rental profit" : "Rental principal" }, line.amount));
}

// ─────────────────────────────────────────────────────────────────────────────
// Posting & reversal
// ─────────────────────────────────────────────────────────────────────────────

const receiptInclude = {
  lineItems: { orderBy: { rowCode: "asc" } },
  member: { select: { id: true, memberNumber: true, passbookNumber: true, fullNameEn: true, fullNameBn: true, mobileNumber: true } },
  collector: { select: { id: true, fullNameEn: true, fullNameBn: true } },
  reversedBy: { select: { id: true, fullNameEn: true } },
} satisfies Prisma.CollectionReceiptInclude;
export type ReceiptWithLines = Prisma.CollectionReceiptGetPayload<{ include: typeof receiptInclude }>;

/**
 * Atomic receipt engine. Caller owns the transaction. Returns the created receipt.
 * Order: settings lock (numbering + period check) → journal → receipt rows → sub-ledgers.
 */
export async function postCollectionReceiptInsideTx(
  tx: Tx,
  actor: { id: string; role: SessionUser["role"] },
  input: CreateReceiptInput,
  opts: { reconciliationBatchId?: string | null; ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<ReceiptWithLines> {
  const date = toDateOnly(input.receiptDate);
  const today = businessToday();
  if (date > today) throw unprocessable("FUTURE_DATE", "Receipt date cannot be in the future.");
  const settings = await beginPosting(tx, date);

  const member = await tx.member.findUnique({ where: { id: input.memberId }, select: { id: true, memberNumber: true, fullNameEn: true, status: true } });
  if (!member) throw new HttpError(404, "MEMBER_NOT_FOUND", "Member not found.");
  if (member.status === "CLOSED" || member.status === "DECEASED") throw unprocessable("MEMBER_NOT_ACTIVE", `Member ${member.memberNumber} is ${member.status.toLowerCase()}.`);

  const total = sum(input.lineItems.map((l) => l.amount));
  if (total.isZero() || !total.eq(money(input.expectedTotalAmount))) {
    throw unprocessable("TOTAL_MISMATCH", `Line items total ${total.toFixed(2)} but the receipt total is ${money(input.expectedTotalAmount).toFixed(2)}.`);
  }
  if (input.lineItems.some((l) => money(l.amount).isZero())) throw unprocessable("ZERO_LINE", "Remove rows with a zero amount.");

  let receiptNumber: string;
  if (input.manualReceiptNumber) {
    if (/^\d+$/.test(input.manualReceiptNumber) && Number(input.manualReceiptNumber) >= settings.nextReceiptNumber) {
      throw unprocessable("MANUAL_NUMBER_IN_AUTO_RANGE", `Manual receipt numbers must be below ${settings.nextReceiptNumber}.`);
    }
    if (await tx.collectionReceipt.findUnique({ where: { receiptNumber: input.manualReceiptNumber }, select: { id: true } })) {
      throw new HttpError(409, "DUPLICATE_RECEIPT_NUMBER", `Receipt #${input.manualReceiptNumber} already exists.`);
    }
    receiptNumber = input.manualReceiptNumber;
  } else {
    receiptNumber = String(settings.nextReceiptNumber);
    await tx.systemSetting.update({ where: { id: "default" }, data: { nextReceiptNumber: { increment: 1 } } });
  }
  const lastScroll = await tx.collectionReceipt.aggregate({ where: { receiptDate: date }, _max: { scrollNumber: true } });
  const scrollNumber = (lastScroll._max.scrollNumber ?? 0) + 1;

  const lines: (PostedLine & { gl: string; note?: string })[] = [];
  for (const l of input.lineItems) {
    let resolved;
    try {
      resolved = resolveReceiptLine(l.rowCode, l.subTypeKey);
    } catch {
      throw unprocessable("INVALID_SUBTYPE", `${l.subTypeKey} is not valid for code ${l.rowCode}.`);
    }
    const acc = await resolveTarget(tx, member.id, resolved.target, l);
    lines.push({ rowCode: l.rowCode, subTypeKey: resolved.key, target: resolved.target, targetId: acc?.id ?? null, accountNumber: acc?.accountNumber ?? l.accountNumber ?? null, amount: money(l.amount), gl: resolved.glAccountCode, note: l.customNote });
  }

  const receiptId = randomUUID();
  const reference = input.paymentMode === "CASH" ? null : (input.bankOrMfsReference ?? null);
  const journal = await postJournalEntryInsideTx(tx, {
    entryDate: date,
    referenceType: "COLLECTION_RECEIPT",
    referenceId: receiptId,
    narration: `Collection Receipt #${receiptNumber} — ${member.fullNameEn} (${member.memberNumber})`,
    createdById: actor.id,
    lines: [
      { glAccountCode: paymentModeGl(input.paymentMode), debit: total, memberId: member.id },
      ...lines.map((l) => ({ glAccountCode: l.gl, credit: l.amount, memberId: member.id, subAccountNo: l.accountNumber, lineNarration: `Code ${l.rowCode} ${l.subTypeKey}` })),
    ],
  });

  const words = amountInWords(total);
  const desc = (lang: "en" | "bn", l: (typeof lines)[number]) => {
    const base = translate(lang, `receipt.subTypes.${l.subTypeKey}` as TranslationKey);
    return (l.note ? `${base} — ${l.note}` : base).slice(0, 250);
  };
  await tx.collectionReceipt.create({
    data: {
      id: receiptId,
      idempotencyKey: input.idempotencyKey,
      receiptNumber,
      scrollNumber,
      receiptDate: date,
      memberId: member.id,
      totalAmount: toDbMoney(total),
      amountInWordsEn: words.en,
      amountInWordsBn: words.bn,
      paymentMode: input.paymentMode,
      bankOrMfsReference: reference,
      collectorId: actor.id,
      reconciliationBatchId: opts.reconciliationBatchId ?? null,
      journalEntryId: journal.id,
      remarks: input.remarks || null,
      lineItems: {
        create: lines.map((l) => ({
          rowCode: l.rowCode,
          subTypeKey: l.subTypeKey,
          accountNumber: l.accountNumber,
          targetSubAccountId: l.targetId,
          descriptionEn: desc("en", l),
          descriptionBn: desc("bn", l),
          amount: toDbMoney(l.amount),
          glAccountCode: l.gl,
        })),
      },
    },
  });

  const ctx: LineCtx = {
    receiptId,
    receiptNo: receiptNumber,
    journalEntryId: journal.id,
    date,
    today,
    mode: input.paymentMode,
    reference,
    actorId: actor.id,
    memberId: member.id,
    batchId: opts.reconciliationBatchId ?? null,
    defaulterThreshold: settings.defaulterMonthsThreshold,
    shareUnit: money(settings.shareUnitValue),
  };
  for (const l of lines) await applyLine(tx, ctx, l, 1);

  await writeAudit(tx, {
    actor,
    action: "CREATE_RECEIPT",
    entityType: "CollectionReceipt",
    entityId: receiptId,
    after: { receiptNumber, scrollNumber, receiptDate: input.receiptDate, memberNumber: member.memberNumber, total: total.toFixed(2), paymentMode: input.paymentMode, lines: lines.map((l) => ({ code: l.rowCode, sub: l.subTypeKey, account: l.accountNumber, amount: l.amount.toFixed(2) })) },
    ipAddress: opts.ipAddress,
    userAgent: opts.userAgent,
  });
  return tx.collectionReceipt.findUniqueOrThrow({ where: { id: receiptId }, include: receiptInclude });
}

/** POST /api/receipts — idempotent: a replayed key returns the original receipt (`replay: true`). */
export async function createReceipt(user: SessionUser, input: CreateReceiptInput, meta: { ipAddress?: string | null; userAgent?: string | null } = {}) {
  const replay = async () => {
    const existing = await prisma.collectionReceipt.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: receiptInclude });
    if (existing && existing.memberId !== input.memberId) throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "This idempotency key belongs to another receipt.");
    return existing;
  };
  const prior = await replay();
  if (prior) return { receipt: prior, replay: true };
  try {
    const receipt = await prisma.$transaction((tx) => postCollectionReceiptInsideTx(tx, user, input, meta), { timeout: 20_000 });
    queueCreditAlerts([receipt.receiptNumber]); // after commit; never blocks or undoes the posting
    return { receipt, replay: false };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && String(err.meta?.target ?? "").includes("idempotencyKey")) {
      const raced = await replay();
      if (raced) return { receipt: raced, replay: true };
    }
    throw err;
  }
}

/** PIN-gated void: exact inverse sub-ledger mutations + mirrored REVERSAL journal (§4.3). */
export async function reverseReceipt(
  user: SessionUser,
  receiptId: string,
  input: z.infer<typeof reverseReceiptSchema>,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<ReceiptWithLines> {
  const head = await prisma.collectionReceipt.findUnique({ where: { id: receiptId }, select: { id: true, status: true } });
  if (!head) throw new HttpError(404, "RECEIPT_NOT_FOUND", "Receipt not found.");
  if (head.status === "REVERSED") throw new HttpError(409, "ALREADY_REVERSED", "This receipt is already reversed.");
  await verifyStepUp(user, input.pin, { allowPassword: false, entityType: "CollectionReceipt", entityId: receiptId, ...meta });

  return prisma.$transaction(
    async (tx) => {
      await reverseReceiptInsideTx(tx, user, receiptId, input.reason, meta);
      return tx.collectionReceipt.findUniqueOrThrow({ where: { id: receiptId }, include: receiptInclude });
    },
    { timeout: 20_000 },
  );
}

/** Exact inverse of a posted receipt inside the caller's transaction. Returns the original receipt row. */
async function reverseReceiptInsideTx(tx: Tx, user: SessionUser, receiptId: string, reason: string, meta: { ipAddress?: string | null; userAgent?: string | null }) {
  const draft = await tx.collectionReceipt.findUniqueOrThrow({ where: { id: receiptId }, select: { receiptDate: true } });
  const settings = await beginPosting(tx, draft.receiptDate);
  await lockAccountForUpdate(tx, "CollectionReceipt", receiptId);
  const receipt = await tx.collectionReceipt.findUniqueOrThrow({ where: { id: receiptId }, include: { lineItems: true } });
  if (receipt.status !== "POSTED") throw new HttpError(409, "ALREADY_REVERSED", "This receipt is already reversed.");
  if (!receipt.journalEntryId) throw new Error(`RECEIPT_WITHOUT_JOURNAL: ${receipt.receiptNumber}`);

  const reversal = await reverseJournalEntryInsideTx(tx, receipt.journalEntryId, {
    entryDate: receipt.receiptDate,
    narration: `Reversal of Collection Receipt #${receipt.receiptNumber}: ${reason}`.slice(0, 500),
    createdById: user.id,
    referenceId: receipt.id,
  });
  const ctx: LineCtx = {
    receiptId: receipt.id,
    receiptNo: receipt.receiptNumber,
    journalEntryId: reversal.id,
    date: receipt.receiptDate,
    today: businessToday(),
    mode: receipt.paymentMode,
    reference: receipt.bankOrMfsReference,
    actorId: user.id,
    memberId: receipt.memberId,
    batchId: receipt.reconciliationBatchId,
    defaulterThreshold: settings.defaulterMonthsThreshold,
    shareUnit: money(settings.shareUnitValue),
  };
  for (const l of [...receipt.lineItems].reverse()) {
    const { target } = resolveReceiptLine(l.rowCode, l.subTypeKey);
    await applyLine(tx, ctx, { rowCode: l.rowCode, subTypeKey: l.subTypeKey, target, targetId: l.targetSubAccountId, accountNumber: l.accountNumber, amount: money(l.amount) }, -1);
  }
  await tx.collectionReceipt.update({
    where: { id: receipt.id },
    data: { status: "REVERSED", reversedReason: reason.slice(0, 500), reversedById: user.id, reversedAt: new Date() },
  });
  await writeAudit(tx, {
    actor: user,
    action: "REVERSE_RECEIPT",
    entityType: "CollectionReceipt",
    entityId: receipt.id,
    before: { status: "POSTED", receiptNumber: receipt.receiptNumber, total: money(receipt.totalAmount).toFixed(2) },
    after: { status: "REVERSED", reason, reversalJournal: reversal.entryNumber },
    ...meta,
  });
  return receipt;
}

export const correctReceiptSchema = reverseReceiptSchema.extend({ receipt: createReceiptSchema });

/**
 * "Edit" a posted receipt: in ONE transaction the corrected receipt is posted and the original is
 * reversed (its exact inverse), so every sub-ledger, cached balance, schedule and GL line moves
 * together or not at all. The original stays on file as REVERSED, pointing at its replacement.
 */
export async function correctReceipt(
  user: SessionUser,
  receiptId: string,
  input: z.infer<typeof correctReceiptSchema>,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<ReceiptWithLines> {
  const head = await prisma.collectionReceipt.findUnique({ where: { id: receiptId }, select: { status: true, receiptNumber: true, reconciliationBatchId: true } });
  if (!head) throw new HttpError(404, "RECEIPT_NOT_FOUND", "Receipt not found.");
  if (head.status === "REVERSED") throw new HttpError(409, "ALREADY_REVERSED", "This receipt is already reversed.");
  await verifyStepUp(user, input.pin, { allowPassword: false, entityType: "CollectionReceipt", entityId: receiptId, ...meta });

  const fresh = await prisma.$transaction(
    async (tx) => {
      // Reverse FIRST (a payment that closed a loan must reopen it before the corrected amount can land),
      // then post. The settings row stays locked for the whole transaction, so the replacement is
      // guaranteed the next auto number, which the (frozen-once-reversed) original can name up front.
      const { nextReceiptNumber } = await beginPosting(tx, toDateOnly(input.receipt.receiptDate));
      await reverseReceiptInsideTx(tx, user, receiptId, `Corrected by #${nextReceiptNumber}: ${input.reason}`, meta);
      const remarks = `Correction of #${head.receiptNumber}: ${input.reason}`.slice(0, 500);
      const created = await postCollectionReceiptInsideTx(tx, user, { ...input.receipt, manualReceiptNumber: undefined, remarks }, { reconciliationBatchId: head.reconciliationBatchId, ...meta });
      if (created.receiptNumber !== String(nextReceiptNumber)) throw new Error(`CORRECTION_NUMBER_DRIFT: expected ${nextReceiptNumber}, got ${created.receiptNumber}`);
      await writeAudit(tx, {
        actor: user,
        action: "CORRECT_RECEIPT",
        entityType: "CollectionReceipt",
        entityId: receiptId,
        before: { receiptNumber: head.receiptNumber },
        after: { replacementId: created.id, replacementNumber: created.receiptNumber, total: money(created.totalAmount).toFixed(2), reason: input.reason },
        ...meta,
      });
      return created;
    },
    { timeout: 30_000 },
  );
  queueCreditAlerts([fresh.receiptNumber]);
  return fresh;
}

/** Receipt for printing / reprint. Tellers see only their own receipts. */
export async function getReceipt(user: SessionUser, id: string): Promise<ReceiptWithLines> {
  const receipt = await prisma.collectionReceipt.findFirst({ where: { AND: [{ id }, buildReceiptScopeWhere(user)] }, include: receiptInclude });
  if (!receipt) throw new HttpError(404, "RECEIPT_NOT_FOUND", "Receipt not found.");
  return receipt;
}
