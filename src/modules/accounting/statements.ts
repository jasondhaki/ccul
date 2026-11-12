/**
 * Double-entry financial statements & statutory year-end closing (Phase 7.2).
 * Every figure is derived from posted JournalLines (the GL is the source of truth); reversals are
 * already mirror entries, so nothing is filtered except YEAR_END_CLOSING in the I&E statement.
 */
import type { Role } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { CHART_OF_ACCOUNTS, getGlAccount, isDebitNormal, type GlCategory } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { addDays, businessToday, isoDate, toDateOnly } from "@/lib/interest-calculator";
import { Decimal, money, round2, sum, ZERO } from "@/lib/money";
import { HttpError } from "@/lib/rbac";
import { verifyStepUp } from "@/lib/step-up";
import { beginPosting, postJournalEntryInsideTx } from "@/modules/ledger/service";
import type { SessionUser } from "@/types/auth";

export const STATEMENT_ROLES: readonly Role[] = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "AUDITOR"];
export const YEAR_END_ROLES: readonly Role[] = ["SUPER_ADMIN"];
export const CASH_CODES = ["1010"] as const;
export const BANK_CODES = ["1020", "1030"] as const;
const LIQUID = new Set<string>([...CASH_CODES, ...BANK_CODES]);
const YEAR_END_REF = "YEAR_END_CLOSING";

type Totals = Map<string, { debit: Decimal; credit: Decimal }>;

/** Σ debit / Σ credit per GL head over entryDate ∈ [from, to] (from = null → since inception). */
async function glTotals(from: Date | null, to: Date, opts: { excludeClosing?: boolean } = {}): Promise<Totals> {
  const rows = await prisma.journalLine.groupBy({
    by: ["glAccountCode"],
    where: {
      journalEntry: {
        entryDate: from ? { gte: from, lte: to } : { lte: to },
        ...(opts.excludeClosing ? { referenceType: { not: YEAR_END_REF } } : {}),
      },
    },
    _sum: { debit: true, credit: true },
  });
  return new Map(rows.map((r) => [r.glAccountCode, { debit: money(r._sum.debit ?? 0), credit: money(r._sum.credit ?? 0) }]));
}

/** Balance in the head's normal-balance sign (ASSET/EXPENSE: Dr − Cr, others Cr − Dr). */
function normalBalance(category: GlCategory, t: { debit: Decimal; credit: Decimal } | undefined): Decimal {
  if (!t) return ZERO;
  return isDebitNormal(category) ? t.debit.minus(t.credit) : t.credit.minus(t.debit);
}

const s = (d: Decimal) => d.toFixed(2);
const head = (code: string) => {
  const a = getGlAccount(code);
  return { code, nameEn: a.nameEn, nameBn: a.nameBn };
};

function assertRange(from: Date, to: Date) {
  if (from > to) throw new HttpError(400, "INVALID_RANGE", "The start date must be on or before the end date.");
}

// ───────────────────────────── 1. Cash Book & Bank Ledger ─────────────────────────────

export interface LedgerBookRow {
  date: string;
  entryNumber: string;
  referenceType: string;
  narration: string;
  glAccountCode: string;
  debit: string;
  credit: string;
  balance: string;
}

/** ক্যাশ বহি (1010) or ব্যাংক লেজার (1020 + 1030): opening, every movement with a running balance, closing. */
export async function getLedgerBook(kind: "CASH" | "BANK", from: Date, to: Date) {
  return { kind, ...(await getGlLedger(kind === "CASH" ? [...CASH_CODES] : [...BANK_CODES], from, to)) };
}

/** Ready-made ledgers asked for by the committee: service charge and penalty (fine) collections. */
export const LEDGER_PRESETS: Record<string, string[]> = {
  service: ["4010", "4015", "4018"],
  penalty: ["4020", "4030", "4040"],
};

/** Parses `?accounts=` (a preset name or comma-separated GL codes of one category). */
export function parseLedgerAccounts(raw: string | null | undefined): string[] {
  const codes = raw ? (LEDGER_PRESETS[raw] ?? raw.split(",").map((c) => c.trim()).filter(Boolean)) : LEDGER_PRESETS.service!;
  if (codes.length === 0 || codes.length > 10) throw new HttpError(400, "INVALID_ACCOUNTS", "Choose between 1 and 10 GL heads.");
  const categories = new Set(codes.map((c) => {
    try {
      return getGlAccount(c).category;
    } catch {
      throw new HttpError(400, "INVALID_ACCOUNTS", `Unknown GL head ${c}.`);
    }
  }));
  if (categories.size > 1) throw new HttpError(400, "INVALID_ACCOUNTS", "All heads in one ledger must be of the same type.");
  return [...new Set(codes)];
}

/**
 * Ledger (খতিয়ান) of any GL head(s): opening, every posting with a running balance, closing.
 * The running balance follows the heads' normal side (Dr for assets/expenses, Cr for the rest).
 */
export async function getGlLedger(codes: string[], from: Date, to: Date) {
  assertRange(from, to);
  const category = getGlAccount(codes[0]!).category;
  const drNormal = isDebitNormal(category);
  const opening = await glTotals(null, addDays(from, -1));
  const openingBalance = sum(codes.map((c) => normalBalance(category, opening.get(c))));
  const lines = await prisma.journalLine.findMany({
    where: { glAccountCode: { in: codes }, journalEntry: { entryDate: { gte: from, lte: to } } },
    select: {
      glAccountCode: true, debit: true, credit: true, lineNarration: true,
      journalEntry: { select: { entryDate: true, entryNumber: true, referenceType: true, narration: true } },
    },
    orderBy: [{ journalEntry: { entryDate: "asc" } }, { journalEntry: { entryNumber: "asc" } }],
  });
  let bal = openingBalance;
  const rows: LedgerBookRow[] = lines.map((l) => {
    const dr = money(l.debit);
    const cr = money(l.credit);
    bal = drNormal ? bal.plus(dr).minus(cr) : bal.plus(cr).minus(dr);
    return {
      date: isoDate(l.journalEntry.entryDate),
      entryNumber: l.journalEntry.entryNumber,
      referenceType: l.journalEntry.referenceType,
      narration: l.journalEntry.narration,
      glAccountCode: l.glAccountCode,
      debit: s(dr),
      credit: s(cr),
      balance: s(bal),
    };
  });
  return {
    accounts: codes.map(head),
    category,
    from: isoDate(from),
    to: isoDate(to),
    openingBalance: s(openingBalance),
    totalDebit: s(sum(rows.map((r) => money(r.debit)))),
    totalCredit: s(sum(rows.map((r) => money(r.credit)))),
    closingBalance: s(bal),
    rows,
  };
}

// ─────────────────────────────── Daily Transaction Journal ───────────────────────────────

export const JOURNAL_MAX_ENTRIES = 1500;

/** জাবেদা বহি: every journal entry in the period with its Dr/Cr lines, in posting order. */
export async function getJournal(from: Date, to: Date) {
  assertRange(from, to);
  const where = { entryDate: { gte: from, lte: to } };
  const [count, entries] = await Promise.all([
    prisma.journalEntry.count({ where }),
    prisma.journalEntry.findMany({
      where,
      orderBy: [{ entryDate: "asc" }, { entryNumber: "asc" }],
      take: JOURNAL_MAX_ENTRIES,
      select: {
        entryNumber: true, entryDate: true, referenceType: true, narration: true, totalDebit: true, totalCredit: true,
        lines: { select: { glAccountCode: true, debit: true, credit: true, subAccountNo: true }, orderBy: [{ debit: "desc" }, { glAccountCode: "asc" }] },
      },
    }),
  ]);
  return {
    from: isoDate(from),
    to: isoDate(to),
    entryCount: count,
    truncated: count > entries.length,
    totalDebit: s(sum(entries.map((e) => money(e.totalDebit)))),
    totalCredit: s(sum(entries.map((e) => money(e.totalCredit)))),
    entries: entries.map((e) => ({
      entryNumber: e.entryNumber,
      date: isoDate(e.entryDate),
      referenceType: e.referenceType,
      narration: e.narration,
      lines: e.lines.map((l) => ({ ...head(l.glAccountCode), subAccountNo: l.subAccountNo, debit: s(money(l.debit)), credit: s(money(l.credit)) })),
    })),
  };
}

// ───────────────────────── 2. Receipt & Payment Account ─────────────────────────

/**
 * প্রাপ্তি ও প্রদান হিসাব. For every entry touching cash/bank, its non-liquid credits are receipts
 * and its non-liquid debits are payments (gross, per GL head). Since each entry balances,
 * opening + receipts − payments = closing exactly; cash ↔ bank contra nets out.
 */
export async function getReceiptsAndPayments(from: Date, to: Date) {
  assertRange(from, to);
  const liquid = [...LIQUID];
  const opening = await glTotals(null, addDays(from, -1));
  const openingBalance = sum(liquid.map((c) => normalBalance("ASSET", opening.get(c))));
  const rows = await prisma.journalLine.groupBy({
    by: ["glAccountCode"],
    where: {
      glAccountCode: { notIn: liquid },
      journalEntry: { entryDate: { gte: from, lte: to }, lines: { some: { glAccountCode: { in: liquid } } } },
    },
    _sum: { debit: true, credit: true },
  });
  const receipts = rows
    .filter((r) => money(r._sum.credit ?? 0).gt(0))
    .map((r) => ({ ...head(r.glAccountCode), amount: s(money(r._sum.credit ?? 0)) }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const payments = rows
    .filter((r) => money(r._sum.debit ?? 0).gt(0))
    .map((r) => ({ ...head(r.glAccountCode), amount: s(money(r._sum.debit ?? 0)) }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const totalReceipts = sum(receipts.map((r) => money(r.amount)));
  const totalPayments = sum(payments.map((r) => money(r.amount)));
  const closingBalance = openingBalance.plus(totalReceipts).minus(totalPayments);
  // Cross-check against the ledger itself — the statement must tie out.
  const closingTotals = await glTotals(null, to);
  const ledgerClosing = sum(liquid.map((c) => normalBalance("ASSET", closingTotals.get(c))));
  return {
    from: isoDate(from),
    to: isoDate(to),
    openingBalance: s(openingBalance),
    receipts,
    payments,
    totalReceipts: s(totalReceipts),
    totalPayments: s(totalPayments),
    grandTotal: s(openingBalance.plus(totalReceipts)), // = payments + closing; both sides of the account foot to this
    closingBalance: s(closingBalance),
    balanced: closingBalance.eq(ledgerClosing),
  };
}

// ──────────────────────── 3. Income & Expenditure Statement ────────────────────────

/** আয়-ব্যয় হিসাব over [from, to]; closing entries are excluded so a closed year still shows its result. */
export async function getIncomeExpenditure(from: Date, to: Date) {
  assertRange(from, to);
  const totals = await glTotals(from, to, { excludeClosing: true });
  const pick = (category: GlCategory) =>
    CHART_OF_ACCOUNTS.filter((a) => a.category === category)
      .map((a) => ({ ...head(a.code), amount: normalBalance(category, totals.get(a.code)) }))
      .filter((r) => !r.amount.isZero())
      .map((r) => ({ ...r, amount: s(r.amount) }));
  const income = pick("REVENUE");
  const expenditure = pick("EXPENSE");
  const totalIncome = sum(income.map((r) => money(r.amount)));
  const totalExpenditure = sum(expenditure.map((r) => money(r.amount)));
  return {
    from: isoDate(from),
    to: isoDate(to),
    income,
    expenditure,
    totalIncome: s(totalIncome),
    totalExpenditure: s(totalExpenditure),
    netSurplus: s(totalIncome.minus(totalExpenditure)),
  };
}

// ─────────────────────────────── 4. Trial Balance ───────────────────────────────

/** রেওয়ামিল as of a date: every head's closing balance in its Dr or Cr column; Σ Dr must equal Σ Cr. */
export async function getTrialBalance(asOf: Date) {
  const totals = await glTotals(null, asOf);
  const rows = CHART_OF_ACCOUNTS.map((a) => {
    const t = totals.get(a.code);
    const net = t ? t.debit.minus(t.credit) : ZERO; // Dr-positive
    return { ...head(a.code), category: a.category, debit: s(net.gt(0) ? net : ZERO), credit: s(net.lt(0) ? net.neg() : ZERO) };
  }).filter((r) => r.debit !== "0.00" || r.credit !== "0.00");
  const totalDebit = sum(rows.map((r) => money(r.debit)));
  const totalCredit = sum(rows.map((r) => money(r.credit)));
  return { asOf: isoDate(asOf), rows, totalDebit: s(totalDebit), totalCredit: s(totalCredit), balanced: totalDebit.eq(totalCredit) };
}

// ─────────────────────────────── 5. Balance Sheet ───────────────────────────────

/**
 * উদ্বৃত্তপত্র as of a date. Revenue/expense not yet closed into reserves appears as
 * "Current-period surplus" under equity, so Assets = Liabilities + Equity always holds.
 */
export async function getBalanceSheet(asOf: Date) {
  const totals = await glTotals(null, asOf);
  const section = (category: GlCategory) =>
    CHART_OF_ACCOUNTS.filter((a) => a.category === category)
      .map((a) => ({ ...head(a.code), amount: normalBalance(category, totals.get(a.code)) }))
      .filter((r) => !r.amount.isZero());
  const assets = section("ASSET");
  const liabilities = section("LIABILITY");
  const equity = section("EQUITY");
  const unclosedSurplus = sum(section("REVENUE").map((r) => r.amount)).minus(sum(section("EXPENSE").map((r) => r.amount)));
  const totalAssets = sum(assets.map((r) => r.amount));
  const totalLiabilities = sum(liabilities.map((r) => r.amount));
  const totalEquity = sum(equity.map((r) => r.amount)).plus(unclosedSurplus);
  const fmt = <R extends { amount: Decimal }>(rows: R[]) => rows.map((r) => ({ ...r, amount: s(r.amount) }));
  return {
    asOf: isoDate(asOf),
    assets: fmt(assets),
    liabilities: fmt(liabilities),
    equity: fmt(equity),
    unclosedSurplus: s(unclosedSurplus),
    totalAssets: s(totalAssets),
    totalLiabilities: s(totalLiabilities),
    totalEquity: s(totalEquity),
    totalLiabilitiesAndEquity: s(totalLiabilities.plus(totalEquity)),
    balanced: totalAssets.eq(totalLiabilities.plus(totalEquity)),
  };
}

// ─────────────────────────── Statutory Year-End Closing ───────────────────────────

export const yearEndCloseSchema = z.object({
  closingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  pin: z.string().min(1).max(200),
});

export interface YearEndPlan {
  closingDate: string;
  periodFrom: string | null;
  previousClosedThrough: string | null;
  reservePercent: string;
  coopDevPercent: string;
  totalIncome: string;
  totalExpenditure: string;
  netSurplus: string;
  statutoryReserve: string; // → 3010
  coopDevFund: string; // → 2080
  retainedEarnings: string; // → 3020 (negative = deficit absorbed)
  trialBalanced: boolean;
  /** Closing lines; zero-balance heads are omitted. */
  lines: { glAccountCode: string; debit: string; credit: string }[];
}

/**
 * Builds (but does not post) the closing entry: every revenue/expense head is zeroed as of the
 * closing date and the surplus is split 15% → 3010, 3% → 2080, remainder → 3020. A deficit goes
 * wholly to 3020; no reserve is created from a loss.
 */
export function buildPlan(
  totals: Totals,
  closingDate: Date,
  settings: { statutoryReservePercent: unknown; coopDevFundPercent: unknown; closedThroughDate: Date | null },
): YearEndPlan {
  const lines: { glAccountCode: string; debit: Decimal; credit: Decimal }[] = [];
  let income = ZERO;
  let expenditure = ZERO;
  for (const a of CHART_OF_ACCOUNTS) {
    if (a.category !== "REVENUE" && a.category !== "EXPENSE") continue;
    const t = totals.get(a.code);
    if (!t) continue;
    const net = t.debit.minus(t.credit); // Dr-positive; zero it with the opposite side
    if (net.isZero()) continue;
    lines.push({ glAccountCode: a.code, debit: net.lt(0) ? net.neg() : ZERO, credit: net.gt(0) ? net : ZERO });
    if (a.category === "REVENUE") income = income.plus(net.neg());
    else expenditure = expenditure.plus(net);
  }
  const surplus = income.minus(expenditure);
  const reservePct = money(String(settings.statutoryReservePercent));
  const coopPct = money(String(settings.coopDevFundPercent));
  const reserve = surplus.gt(0) ? round2(surplus.times(reservePct).div(100)) : ZERO;
  const coop = surplus.gt(0) ? round2(surplus.times(coopPct).div(100)) : ZERO;
  const retained = surplus.minus(reserve).minus(coop);
  if (reserve.gt(0)) lines.push({ glAccountCode: "3010", debit: ZERO, credit: reserve });
  if (coop.gt(0)) lines.push({ glAccountCode: "2080", debit: ZERO, credit: coop });
  if (!retained.isZero()) lines.push({ glAccountCode: "3020", debit: retained.lt(0) ? retained.neg() : ZERO, credit: retained.gt(0) ? retained : ZERO });

  const allDr = sum([...totals.values()].map((t) => t.debit));
  const allCr = sum([...totals.values()].map((t) => t.credit));
  return {
    closingDate: isoDate(closingDate),
    periodFrom: settings.closedThroughDate ? isoDate(addDays(settings.closedThroughDate, 1)) : null,
    previousClosedThrough: settings.closedThroughDate ? isoDate(settings.closedThroughDate) : null,
    reservePercent: reservePct.toFixed(2),
    coopDevPercent: coopPct.toFixed(2),
    totalIncome: s(income),
    totalExpenditure: s(expenditure),
    netSurplus: s(surplus),
    statutoryReserve: s(reserve),
    coopDevFund: s(coop),
    retainedEarnings: s(retained),
    trialBalanced: allDr.eq(allCr),
    lines: lines.map((l) => ({ glAccountCode: l.glAccountCode, debit: s(l.debit), credit: s(l.credit) })),
  };
}

function assertClosable(closingDate: Date, closedThrough: Date | null) {
  if (isoDate(closingDate) > isoDate(businessToday())) {
    throw new HttpError(422, "FUTURE_CLOSING_DATE", "The books cannot be closed for a date that has not ended yet.");
  }
  if (closedThrough && isoDate(closingDate) <= isoDate(closedThrough)) {
    throw new HttpError(422, "PERIOD_ALREADY_CLOSED", `The books are already closed through ${isoDate(closedThrough)}.`);
  }
}

export async function previewYearEndClose(closingDate: Date): Promise<YearEndPlan> {
  const settings = await prisma.systemSetting.findUniqueOrThrow({ where: { id: "default" } });
  assertClosable(closingDate, settings.closedThroughDate);
  return buildPlan(await glTotals(null, closingDate), closingDate, settings);
}

/**
 * Posts the YEAR_END_CLOSING journal, then locks the period (closedThroughDate) — all in one
 * transaction behind the SystemSetting lock, so no receipt can slip in between the snapshot and the lock.
 */
export async function closeFinancialYear(
  user: SessionUser,
  input: z.infer<typeof yearEndCloseSchema>,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const closingDate = toDateOnly(input.closingDate);
  await verifyStepUp(user, input.pin, { allowPassword: false, entityType: "SystemSetting", entityId: "default", ...meta });

  return prisma.$transaction(
    async (tx) => {
      const settings = await beginPosting(tx, closingDate); // SystemSetting FOR UPDATE + 422 on a closed date
      assertClosable(closingDate, settings.closedThroughDate);
      const rows = await tx.journalLine.groupBy({
        by: ["glAccountCode"],
        where: { journalEntry: { entryDate: { lte: closingDate } } },
        _sum: { debit: true, credit: true },
      });
      const totals: Totals = new Map(rows.map((r) => [r.glAccountCode, { debit: money(r._sum.debit ?? 0), credit: money(r._sum.credit ?? 0) }]));
      const plan = buildPlan(totals, closingDate, settings);
      if (!plan.trialBalanced) throw new HttpError(409, "TRIAL_BALANCE_MISMATCH", "The trial balance does not agree; closing is blocked.");

      let journal: { id: string; entryNumber: string } | null = null;
      if (plan.lines.length > 0) {
        journal = await postJournalEntryInsideTx(tx, {
          entryDate: closingDate,
          referenceType: YEAR_END_REF,
          referenceId: plan.closingDate,
          narration: `Statutory year-end closing ${plan.closingDate}: net surplus ${plan.netSurplus} (reserve ${plan.reservePercent}%, co-op dev ${plan.coopDevPercent}%)`,
          createdById: user.id,
          lines: plan.lines.map((l) => ({ ...l, lineNarration: "Year-end closing" })),
        });
      }
      await tx.systemSetting.update({
        where: { id: "default" },
        data: { closedThroughDate: closingDate, currentFiscalYear: closingDate.getUTCFullYear() + 1 },
      });
      await writeAudit(tx, {
        actor: { id: user.id, role: user.role },
        action: "YEAR_END_CLOSED",
        entityType: "SystemSetting",
        entityId: "default",
        before: { closedThroughDate: plan.previousClosedThrough, currentFiscalYear: settings.currentFiscalYear },
        after: { ...plan, journalEntryNumber: journal?.entryNumber ?? null },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return { ...plan, journalEntryNumber: journal?.entryNumber ?? null };
    },
    { timeout: 30_000 },
  );
}

// ─────────────────────────────── Dispatcher (page + API) ───────────────────────────────

export const STATEMENTS = ["cash-book", "bank-ledger", "gl-ledger", "journal", "receipts-payments", "income-expenditure", "trial-balance", "balance-sheet"] as const;
export type StatementKind = (typeof STATEMENTS)[number];

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Resolves ?statement=&from=&to=[&accounts=] into a statement. Defaults: 1 Jan of the current year →
 * today, except the journal, which defaults to a single day (a day book).
 */
export async function loadStatement(kind: string, fromStr?: string | null, toStr?: string | null, accounts?: string | null) {
  if (!(STATEMENTS as readonly string[]).includes(kind)) throw new HttpError(400, "INVALID_STATEMENT", `statement must be one of ${STATEMENTS.join(", ")}.`);
  for (const v of [fromStr, toStr]) if (v && !ISO.test(v)) throw new HttpError(400, "INVALID_DATE", "Dates must be YYYY-MM-DD.");
  const to = toStr ? toDateOnly(toStr) : businessToday();
  const from = fromStr ? toDateOnly(fromStr) : kind === "journal" ? to : toDateOnly(`${to.getUTCFullYear()}-01-01`);
  switch (kind as StatementKind) {
    case "cash-book": return { kind: "cash-book" as const, data: await getLedgerBook("CASH", from, to) };
    case "bank-ledger": return { kind: "bank-ledger" as const, data: await getLedgerBook("BANK", from, to) };
    case "gl-ledger": return { kind: "gl-ledger" as const, data: { ...(await getGlLedger(parseLedgerAccounts(accounts), from, to)), accountsParam: accounts || "service" } };
    case "journal": return { kind: "journal" as const, data: await getJournal(from, to) };
    case "receipts-payments": return { kind: "receipts-payments" as const, data: await getReceiptsAndPayments(from, to) };
    case "income-expenditure": return { kind: "income-expenditure" as const, data: await getIncomeExpenditure(from, to) };
    case "trial-balance": return { kind: "trial-balance" as const, data: await getTrialBalance(to) };
    case "balance-sheet": return { kind: "balance-sheet" as const, data: await getBalanceSheet(to) };
  }
}
export type LoadedStatement = Awaited<ReturnType<typeof loadStatement>>;
