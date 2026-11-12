/**
 * Core ACID double-entry & sub-ledger engine (docs/workflows_and_api_specification.md §4).
 * Every helper here runs INSIDE a caller's prisma.$transaction. Lock order for all financial
 * transactions is: SystemSetting row → JV number advisory lock → account rows. Since every
 * posting path takes the SystemSetting lock first, concurrent postings serialize without deadlocks.
 */
import type { Prisma, SystemSetting } from "@prisma/client";
import { getGlAccount, glBalanceDelta } from "@/lib/chart-of-accounts";
import { isoDate } from "@/lib/interest-calculator";
import { Decimal, money, sum, toDbMoney, ZERO, type MoneyInput } from "@/lib/money";
import { FiscalPeriodLockedError, HttpError } from "@/lib/rbac";

export type Tx = Prisma.TransactionClient;

export const LOCKABLE_TABLES = [
  "ShareAccount",
  "SavingsAccount",
  "TermDepositAccount",
  "FdrAccount",
  "LoanAccount",
  "LeaseAccount",
  "CollectionReceipt",
  "PaymentVoucher",
  "CollectionBatch",
] as const;
export type LockableTable = (typeof LOCKABLE_TABLES)[number];

/** Pessimistic row lock (SELECT … FOR UPDATE). 404 when the row does not exist. */
export async function lockAccountForUpdate(tx: Tx, table: LockableTable, id: string): Promise<void> {
  if (!LOCKABLE_TABLES.includes(table)) throw new Error(`NOT_LOCKABLE: ${table}`);
  const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "${table}" WHERE id = $1 FOR UPDATE`, id);
  if (rows.length === 0) throw new HttpError(404, "ACCOUNT_NOT_FOUND", `${table} not found.`);
}

/**
 * First statement of every financial transaction: locks the SystemSetting row (serializing
 * receipt/voucher numbering) and rejects dates on or before closedThroughDate with 422.
 */
export async function beginPosting(tx: Tx, postingDate: Date): Promise<SystemSetting> {
  await tx.$queryRawUnsafe(`SELECT id FROM "SystemSetting" WHERE id = 'default' FOR UPDATE`);
  const settings = await tx.systemSetting.findUniqueOrThrow({ where: { id: "default" } });
  if (settings.closedThroughDate && isoDate(postingDate) <= isoDate(settings.closedThroughDate)) {
    throw new FiscalPeriodLockedError(settings.closedThroughDate);
  }
  return settings;
}

export interface JournalLineInput {
  glAccountCode: string;
  debit?: MoneyInput;
  credit?: MoneyInput;
  memberId?: string | null;
  subAccountNo?: string | null;
  lineNarration?: string | null;
}

export interface JournalInput {
  entryDate: Date;
  referenceType: string;
  referenceId?: string | null;
  narration: string;
  createdById: string;
  lines: JournalLineInput[];
}

/** Next `JV-{year}-{00001}` number, serialized by a transaction-scoped advisory lock. */
async function nextEntryNumber(tx: Tx, year: number): Promise<string> {
  await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('cmccul:journal-entry-number'))`);
  const prefix = `JV-${year}-`;
  const last = await tx.journalEntry.findFirst({
    where: { entryNumber: { startsWith: prefix } },
    orderBy: { entryNumber: "desc" },
    select: { entryNumber: true },
  });
  const seq = last ? Number(last.entryNumber.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(5, "0")}`;
}

/**
 * Posts a balanced JournalEntry (Σ debit = Σ credit > 0) and moves each GlAccount.currentBalance
 * in its normal-balance direction. Zero lines are dropped; a line must be one-sided and non-negative.
 */
export async function postJournalEntryInsideTx(tx: Tx, input: JournalInput): Promise<{ id: string; entryNumber: string }> {
  const lines = input.lines
    .map((l) => ({ ...l, debit: money(l.debit ?? 0), credit: money(l.credit ?? 0) }))
    .filter((l) => !l.debit.isZero() || !l.credit.isZero());
  for (const l of lines) {
    getGlAccount(l.glAccountCode); // throws on an unknown head
    if (l.debit.isNeg() || l.credit.isNeg() || (!l.debit.isZero() && !l.credit.isZero())) {
      throw new Error(`INVALID_JOURNAL_LINE: ${l.glAccountCode} Dr ${l.debit} Cr ${l.credit}`);
    }
    if (!l.debit.eq(l.debit.toDecimalPlaces(2)) || !l.credit.eq(l.credit.toDecimalPlaces(2))) {
      throw new Error(`SUB_POISHA_JOURNAL_LINE: ${l.glAccountCode}`);
    }
  }
  const totalDebit = sum(lines.map((l) => l.debit));
  const totalCredit = sum(lines.map((l) => l.credit));
  if (totalDebit.isZero() || !totalDebit.eq(totalCredit)) {
    throw new Error(`UNBALANCED_JOURNAL: Dr ${totalDebit.toFixed(2)} ≠ Cr ${totalCredit.toFixed(2)} (${input.narration})`);
  }

  const entryNumber = await nextEntryNumber(tx, input.entryDate.getUTCFullYear());
  const entry = await tx.journalEntry.create({
    data: {
      entryNumber,
      entryDate: input.entryDate,
      referenceType: input.referenceType,
      referenceId: input.referenceId ?? null,
      narration: input.narration.slice(0, 500),
      totalDebit: toDbMoney(totalDebit),
      totalCredit: toDbMoney(totalCredit),
      createdById: input.createdById,
      lines: {
        create: lines.map((l) => ({
          glAccountCode: l.glAccountCode,
          debit: toDbMoney(l.debit),
          credit: toDbMoney(l.credit),
          memberId: l.memberId ?? null,
          subAccountNo: l.subAccountNo ?? null,
          lineNarration: l.lineNarration ?? null,
        })),
      },
    },
    select: { id: true, entryNumber: true },
  });

  const deltas = new Map<string, Decimal>();
  for (const l of lines) {
    const delta = glBalanceDelta(getGlAccount(l.glAccountCode).category, l.debit, l.credit);
    deltas.set(l.glAccountCode, (deltas.get(l.glAccountCode) ?? ZERO).plus(delta));
  }
  // Sorted so concurrent writers always touch GL rows in the same order.
  for (const [code, delta] of [...deltas].sort(([a], [b]) => a.localeCompare(b))) {
    if (!delta.isZero()) await tx.glAccount.update({ where: { code }, data: { currentBalance: { increment: toDbMoney(delta) } } });
  }
  return entry;
}

/** Posts the mirror image of a journal entry (every debit ↔ credit) and flags the original reversed. */
export async function reverseJournalEntryInsideTx(
  tx: Tx,
  originalId: string,
  opts: { entryDate: Date; narration: string; createdById: string; referenceId?: string | null },
): Promise<{ id: string; entryNumber: string }> {
  const original = await tx.journalEntry.findUniqueOrThrow({ where: { id: originalId }, include: { lines: true } });
  if (original.isReversed) throw new HttpError(409, "ALREADY_REVERSED", "This journal entry is already reversed.");
  const reversal = await postJournalEntryInsideTx(tx, {
    entryDate: opts.entryDate,
    referenceType: "REVERSAL",
    referenceId: opts.referenceId ?? original.referenceId,
    narration: opts.narration,
    createdById: opts.createdById,
    lines: original.lines.map((l) => ({
      glAccountCode: l.glAccountCode,
      debit: l.credit,
      credit: l.debit,
      memberId: l.memberId,
      subAccountNo: l.subAccountNo,
      lineNarration: `Reversal: ${l.lineNarration ?? original.entryNumber}`,
    })),
  });
  await tx.journalEntry.update({ where: { id: originalId }, data: { isReversed: true } });
  return reversal;
}

export interface SubLedgerInput {
  voucherNo: string;
  transactionType: Prisma.SubLedgerTransactionUncheckedCreateInput["transactionType"];
  memberId: string;
  referenceAccountType: "SHARE" | "SAVINGS" | "TERM_DEPOSIT" | "FDR" | "LOAN" | "LEASE";
  referenceAccountId: string;
  referenceAccountNo: string;
  rowCode?: string | null;
  debitAmount?: MoneyInput;
  creditAmount?: MoneyInput;
  balanceAfter: MoneyInput;
  paymentMethod?: Prisma.SubLedgerTransactionUncheckedCreateInput["paymentMethod"];
  externalTrxId?: string | null;
  collectedOrPreparedBy: string;
  reconciliationBatchId?: string | null;
  /** null only for memo rows with no GL effect (late-fine assessment; income is recognised on collection). */
  journalEntryId: string | null;
  remarks?: string | null;
}

/** Appends one immutable passbook row carrying the sub-account's exact running balance. */
export async function postSubLedgerTx(tx: Tx, input: SubLedgerInput) {
  const debit = money(input.debitAmount ?? 0);
  const credit = money(input.creditAmount ?? 0);
  if (debit.isNeg() || credit.isNeg() || debit.isZero() === credit.isZero()) {
    throw new Error(`INVALID_SUB_LEDGER_AMOUNTS: Dr ${debit} Cr ${credit}`);
  }
  return tx.subLedgerTransaction.create({
    data: {
      ...input,
      debitAmount: toDbMoney(debit),
      creditAmount: toDbMoney(credit),
      balanceAfter: toDbMoney(input.balanceAfter),
    },
  });
}

/**
 * Shifts a savings account's daily closing balances by `delta` from `date` onward, creating the
 * snapshot for `date` from the latest earlier closing balance when needed (5th–month-end rule input).
 * `balanceAfter` is the account balance after this change; used only when the account has no earlier snapshot.
 */
export async function applySavingsDailyDelta(tx: Tx, savingsAccountId: string, date: Date, delta: Decimal, balanceAfter: Decimal): Promise<void> {
  const existing = await tx.savingsDailyBalance.findUnique({ where: { savingsAccountId_balanceDate: { savingsAccountId, balanceDate: date } } });
  if (!existing) {
    const prior = await tx.savingsDailyBalance.findFirst({
      where: { savingsAccountId, balanceDate: { lt: date } },
      orderBy: { balanceDate: "desc" },
    });
    await tx.savingsDailyBalance.create({
      // No history at all (e.g. migrated balance): start from the balance before this change.
      data: { savingsAccountId, balanceDate: date, closingBalance: toDbMoney(prior ? money(prior.closingBalance) : balanceAfter.minus(delta)) },
    });
  }
  await tx.savingsDailyBalance.updateMany({
    where: { savingsAccountId, balanceDate: { gte: date } },
    data: { closingBalance: { increment: toDbMoney(delta) } },
  });
}
