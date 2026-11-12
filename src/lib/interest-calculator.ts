/**
 * Pure financial math for CMCCUL (docs/domain_and_financial_rules.md §6–§8).
 * No I/O. Every amount is Decimal; rounding to Poisha happens only at row/posting boundaries.
 * All dates are date-only values represented as UTC-midnight `Date`s.
 */
import { Decimal, money, percentToRate, round2, roundTaka, sum, ZERO, type MoneyInput } from "@/lib/money";

// ─────────────────────────────────────────────────────────────────────────────
// Date helpers (UTC date-only)
// ─────────────────────────────────────────────────────────────────────────────

export function utcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

export function toDateOnly(value: Date | string): Date {
  const d = typeof value === "string" ? new Date(`${value.slice(0, 10)}T00:00:00Z`) : value;
  if (Number.isNaN(d.getTime())) throw new RangeError(`INVALID_DATE: ${String(value)}`);
  return utcDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function isoDate(d: Date): string {
  return toDateOnly(d).toISOString().slice(0, 10);
}

/** Today's calendar date in Asia/Dhaka (UTC+6, no DST) as a UTC-midnight date. */
export function businessToday(now: Date = new Date()): Date {
  return toDateOnly(new Date(now.getTime() + 6 * 3_600_000).toISOString());
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function addDays(d: Date, days: number): Date {
  return new Date(toDateOnly(d).getTime() + days * 86_400_000);
}

/** Adds calendar months, clamping the day to the target month's length (Jan 31 + 1m = Feb 28/29). */
export function addMonths(d: Date, months: number): Date {
  const base = toDateOnly(d);
  const total = base.getUTCFullYear() * 12 + base.getUTCMonth() + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return utcDate(y, m, Math.min(base.getUTCDate(), daysInMonth(y, m)));
}

export function diffDays(later: Date, earlier: Date): number {
  return Math.round((toDateOnly(later).getTime() - toDateOnly(earlier).getTime()) / 86_400_000);
}

// ─────────────────────────────────────────────────────────────────────────────
// Holiday calendar & grace window (§8.1)
// ─────────────────────────────────────────────────────────────────────────────

export type HolidayChecker = (d: Date) => boolean;

/** Friday is always a weekly holiday in Bangladesh; `holidays` adds gazetted days. */
export function makeHolidayChecker(holidays: Iterable<Date | string> = []): HolidayChecker {
  const set = new Set<string>();
  for (const h of holidays) set.add(isoDate(toDateOnly(h)));
  return (d) => toDateOnly(d).getUTCDay() === 5 || set.has(isoDate(d));
}

export function shiftToWorkingDay(d: Date, isHoliday: HolidayChecker): Date {
  let cur = toDateOnly(d);
  for (let guard = 0; isHoliday(cur); guard++) {
    if (guard > 60) throw new RangeError("HOLIDAY_SHIFT_OVERFLOW: more than 60 consecutive holidays");
    cur = addDays(cur, 1);
  }
  return cur;
}

/** The last fine-free day for a billing month: the 10th, pushed to the next working day if it is a holiday. */
export function effectiveGraceEndDate(
  year: number,
  month: number,
  isHoliday: HolidayChecker,
  graceEndDay = 10,
): Date {
  return shiftToWorkingDay(utcDate(year, month, graceEndDay), isHoliday);
}

// ─────────────────────────────────────────────────────────────────────────────
// General Savings — 5th-to-last-day minimum balance & bi-annual interest (§6.1)
// ─────────────────────────────────────────────────────────────────────────────

export interface DailyBalance {
  date: Date | string;
  closingBalance: MoneyInput;
}

export const SAVINGS_MIN_BALANCE = money("20.00");

/**
 * Scans one calendar month. Days with no snapshot carry the previous day's balance forward
 * (B(d) is unchanged when nothing was posted). Returns M_m = min over d ∈ [5, T_m] and the month-end balance.
 */
export function scanSavingsMonth(params: {
  year: number;
  month: number;
  openingBalance: MoneyInput; // closing balance of the last day of the previous month
  snapshots: readonly DailyBalance[];
}): { minimumBalance: Decimal; closingBalance: Decimal } {
  const byDay = new Map<string, Decimal>();
  for (const s of params.snapshots) byDay.set(isoDate(toDateOnly(s.date)), money(s.closingBalance));

  const lastDay = daysInMonth(params.year, params.month);
  let balance = money(params.openingBalance);
  let minimum: Decimal | null = null;
  for (let d = 1; d <= lastDay; d++) {
    balance = byDay.get(isoDate(utcDate(params.year, params.month, d))) ?? balance;
    if (d >= 5) minimum = minimum === null ? balance : Decimal.min(minimum, balance);
  }
  return { minimumBalance: minimum ?? balance, closingBalance: balance };
}

export type HalfYearPeriod = "JAN_JUN" | "JUL_DEC";

export interface HalfYearInterestResult {
  months: { month: number; minimumBalance: Decimal; interest: Decimal }[];
  /** JSON-ready `{ "1": "5000.00", ... }` for SavingsInterestPosting.qualifyingMonths */
  qualifyingMonths: Record<string, string>;
  interestAmount: Decimal;
}

/** I = round( Σ M_m × r/12 , 2 ) — monthly terms stay unrounded until the final sum. */
export function halfYearSavingsInterest(params: {
  year: number;
  period: HalfYearPeriod;
  openingBalance: MoneyInput; // balance at close of Dec 31 (JAN_JUN) or Jun 30 (JUL_DEC)
  snapshots: readonly DailyBalance[];
  annualRatePercent: MoneyInput;
}): HalfYearInterestResult {
  const monthlyRate = percentToRate(params.annualRatePercent).div(12);
  const first = params.period === "JAN_JUN" ? 1 : 7;
  let opening = money(params.openingBalance);
  const months: HalfYearInterestResult["months"] = [];

  for (let month = first; month < first + 6; month++) {
    const { minimumBalance, closingBalance } = scanSavingsMonth({
      year: params.year,
      month,
      openingBalance: opening,
      snapshots: params.snapshots,
    });
    const floor = Decimal.max(minimumBalance, ZERO);
    months.push({ month, minimumBalance: floor, interest: floor.mul(monthlyRate) });
    opening = closingBalance;
  }

  return {
    months,
    qualifyingMonths: Object.fromEntries(months.map((m) => [String(m.month), m.minimumBalance.toFixed(2)])),
    interestAmount: round2(sum(months.map((m) => m.interest))),
  };
}

/** MaxWithdrawable = max(0, balance − lien − unpaidFine − 20.00); the 20 BDT floor is released only on closure. */
export function savingsMaxWithdrawable(params: {
  currentBalance: MoneyInput;
  lienLockedAmount: MoneyInput;
  unpaidDepositFine: MoneyInput;
  closingAccount?: boolean;
}): Decimal {
  const floor = params.closingAccount ? ZERO : SAVINGS_MIN_BALANCE;
  const available = money(params.currentBalance)
    .minus(money(params.lienLockedAmount))
    .minus(money(params.unpaidDepositFine))
    .minus(floor);
  return Decimal.max(ZERO, available);
}

// ─────────────────────────────────────────────────────────────────────────────
// MSS (5/10Y) & CESS (14/21Y) term schemes (§6.2, §6.3)
// ─────────────────────────────────────────────────────────────────────────────

export type TermSchemeType = "MONTHLY_SAVINGS_SCHEME" | "CHILD_EDUCATION_SAVINGS";
export type MaturityCalcMode = "EXACT_COMPOUND_FORMULA" | "BYLAW_SLAB_LOOKUP";

export const TERM_INSTALLMENTS: Record<TermSchemeType, readonly number[]> = {
  MONTHLY_SAVINGS_SCHEME: [60, 120],
  CHILD_EDUCATION_SAVINGS: [168, 252],
};

export function assertValidTermTenure(type: TermSchemeType, totalInstallments: number): void {
  if (!TERM_INSTALLMENTS[type].includes(totalInstallments)) {
    throw new RangeError(
      `INVALID_TERM_TENURE: ${type} supports ${TERM_INSTALLMENTS[type].join("/")} installments, got ${totalInstallments}`,
    );
  }
}

/** Annuity-due with monthly compounding: P × [((1+i)^N − 1)/i] × (1+i) + bonus, i = r/12. */
export function termMaturityCompound(params: {
  monthlyInstallment: MoneyInput;
  annualRatePercent: MoneyInput;
  totalInstallments: number;
  bonus?: MoneyInput;
}): Decimal {
  const p = money(params.monthlyInstallment);
  const n = params.totalInstallments;
  const i = percentToRate(params.annualRatePercent).div(12);
  const bonus = money(params.bonus ?? 0);
  if (i.isZero()) return round2(p.mul(n).plus(bonus));
  const growth = i.plus(1).pow(n);
  return round2(p.mul(growth.minus(1).div(i)).mul(i.plus(1)).plus(bonus));
}

export interface TermMaturityResult {
  maturityAmount: Decimal;
  totalPrincipal: Decimal;
  interestPlusBonus: Decimal;
}

export function termMaturity(cfg: {
  calculationMode: MaturityCalcMode;
  monthlyInstallment: MoneyInput;
  totalInstallments: number;
  annualRatePercent: MoneyInput;
  maturityBonusAmount?: MoneyInput;
  guaranteedMaturityAmt?: MoneyInput;
}): TermMaturityResult {
  const totalPrincipal = round2(money(cfg.monthlyInstallment).mul(cfg.totalInstallments));
  let maturityAmount: Decimal;
  if (cfg.calculationMode === "BYLAW_SLAB_LOOKUP") {
    if (cfg.guaranteedMaturityAmt === undefined) throw new RangeError("SLAB_MATURITY_AMOUNT_REQUIRED");
    maturityAmount = round2(cfg.guaranteedMaturityAmt);
    if (maturityAmount.lt(totalPrincipal)) {
      throw new RangeError("SLAB_MATURITY_BELOW_PRINCIPAL: guaranteed amount is less than P × N");
    }
  } else {
    maturityAmount = termMaturityCompound({
      monthlyInstallment: cfg.monthlyInstallment,
      annualRatePercent: cfg.annualRatePercent,
      totalInstallments: cfg.totalInstallments,
      bonus: cfg.maturityBonusAmount,
    });
  }
  return { maturityAmount, totalPrincipal, interestPlusBonus: maturityAmount.minus(totalPrincipal) };
}

/**
 * Premature encashment:
 *  - k < 12 paid installments: principal − fine, zero interest.
 *  - 12 ≤ k < N: I = round(P × r_gs/12 × k(k+1)/2, 2), no bonus.
 */
export function termPrematureEncashment(params: {
  monthlyInstallment: MoneyInput;
  paidInstallments: number;
  totalInstallments: number;
  principalDeposited: MoneyInput;
  unpaidLateFine: MoneyInput;
  generalSavingsRatePercent: MoneyInput;
}): { interest: Decimal; payout: Decimal; rule: "NO_INTEREST_UNDER_12" | "GENERAL_SAVINGS_RATE" } {
  const k = params.paidInstallments;
  if (k >= params.totalInstallments) throw new RangeError("MATURED_USE_MATURITY_PAYOUT");
  const principal = money(params.principalDeposited);
  const fine = money(params.unpaidLateFine);
  if (k < 12) {
    return { interest: ZERO, payout: round2(principal.minus(fine)), rule: "NO_INTEREST_UNDER_12" };
  }
  const interest = round2(
    money(params.monthlyInstallment)
      .mul(percentToRate(params.generalSavingsRatePercent).div(12))
      .mul((k * (k + 1)) / 2),
  );
  return { interest, payout: round2(principal.plus(interest).minus(fine)), rule: "GENERAL_SAVINGS_RATE" };
}

export const CESS_AGE_ERROR = {
  en: "Child age must be between 1 day and 12 years at enrollment.",
  bn: "ভর্তির সময় শিশুর বয়স ১ দিন থেকে ১২ বছরের মধ্যে হতে হবে।",
} as const;

/** 1 day ≤ (start − DOB) and start ≤ DOB + 12 calendar years. */
export function validateCessChildAge(
  childDateOfBirth: Date | string,
  enrollmentDate: Date | string,
): { ok: true; ageDays: number } | { ok: false; error: typeof CESS_AGE_ERROR } {
  const dob = toDateOnly(childDateOfBirth);
  const start = toDateOnly(enrollmentDate);
  const ageDays = diffDays(start, dob);
  if (ageDays < 1 || start.getTime() > addMonths(dob, 12 * 12).getTime()) {
    return { ok: false, error: CESS_AGE_ERROR };
  }
  return { ok: true, ageDays };
}

/** Term installments are billed monthly from the start month, due on the 10th. */
export function generateTermInstallmentSchedule(params: {
  startDate: Date | string;
  totalInstallments: number;
  monthlyInstallment: MoneyInput;
  dueDay?: number;
}): { installmentNo: number; billingYear: number; billingMonth: number; dueDate: Date; amountDue: Decimal }[] {
  const start = toDateOnly(params.startDate);
  const amount = round2(params.monthlyInstallment);
  const dueDay = params.dueDay ?? 10;
  return Array.from({ length: params.totalInstallments }, (_, idx) => {
    const billing = addMonths(utcDate(start.getUTCFullYear(), start.getUTCMonth() + 1, 1), idx);
    const y = billing.getUTCFullYear();
    const m = billing.getUTCMonth() + 1;
    return { installmentNo: idx + 1, billingYear: y, billingMonth: m, dueDate: utcDate(y, m, dueDay), amountDue: amount };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// FDR (§6.4)
// ─────────────────────────────────────────────────────────────────────────────

export type FdrPayoutMode = "AT_MATURITY" | "MONTHLY" | "QUARTERLY" | "YEARLY";
export const FDR_TENURE_MONTHS = [12, 24, 36, 60, 120] as const;

export interface FdrInterestResult {
  periodicPayout: Decimal | null;
  payoutCount: number;
  totalInterest: Decimal;
  maturityAmount: Decimal; // amount returned at maturity (principal only for periodic modes)
}

export function fdrInterest(params: {
  principal: MoneyInput;
  annualRatePercent: MoneyInput;
  tenureMonths: number;
  payoutMode: FdrPayoutMode;
  compounding?: "SIMPLE" | "ANNUAL";
}): FdrInterestResult {
  if (!(FDR_TENURE_MONTHS as readonly number[]).includes(params.tenureMonths)) {
    throw new RangeError(`INVALID_FDR_TENURE: ${params.tenureMonths}`);
  }
  const p = money(params.principal);
  const r = percentToRate(params.annualRatePercent);
  const t = params.tenureMonths;

  if (params.payoutMode === "AT_MATURITY") {
    const maturityAmount =
      params.compounding === "ANNUAL"
        ? round2(p.mul(r.plus(1).pow(new Decimal(t).div(12))))
        : round2(p.mul(r.mul(t).div(12).plus(1)));
    return { periodicPayout: null, payoutCount: 1, totalInterest: maturityAmount.minus(p), maturityAmount };
  }

  const perYear = { MONTHLY: 12, QUARTERLY: 4, YEARLY: 1 }[params.payoutMode];
  const periodicPayout = round2(p.mul(r).div(perYear));
  const payoutCount = (t * perYear) / 12;
  return { periodicPayout, payoutCount, totalInterest: periodicPayout.mul(payoutCount), maturityAmount: round2(p) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Loans — reducing balance & flat rate (§7.3)
// ─────────────────────────────────────────────────────────────────────────────

export type InstallmentFrequency = "DAILY" | "WEEKLY" | "BI_WEEKLY" | "MONTHLY";
export type InterestMethod = "REDUCING_BALANCE" | "FLAT_RATE";

export const PERIODS_PER_YEAR: Record<InstallmentFrequency, number> = {
  MONTHLY: 12,
  BI_WEEKLY: 26,
  WEEKLY: 52,
  DAILY: 365,
};

/**
 * Due dates after disbursement. MONTHLY: the 10th of each following month; WEEKLY/BI_WEEKLY: every 7/14 days;
 * DAILY: each working day. All are pushed past Fridays/holidays.
 * Billing year/month come from the nominal (pre-shift) date.
 */
export function generateDueDates(params: {
  disbursementDate: Date | string;
  count: number;
  frequency: InstallmentFrequency;
  isHoliday: HolidayChecker;
  dueDay?: number;
}): { dueDate: Date; billingYear: number; billingMonth: number }[] {
  const start = toDateOnly(params.disbursementDate);
  const out: { dueDate: Date; billingYear: number; billingMonth: number }[] = [];
  const nominalToRow = (nominal: Date) => ({
    dueDate: shiftToWorkingDay(nominal, params.isHoliday),
    billingYear: nominal.getUTCFullYear(),
    billingMonth: nominal.getUTCMonth() + 1,
  });

  if (params.frequency === "MONTHLY") {
    const dueDay = params.dueDay ?? 10;
    for (let k = 1; k <= params.count; k++) {
      const month = addMonths(utcDate(start.getUTCFullYear(), start.getUTCMonth() + 1, 1), k);
      const y = month.getUTCFullYear();
      const m = month.getUTCMonth() + 1;
      out.push(nominalToRow(utcDate(y, m, Math.min(dueDay, daysInMonth(y, m)))));
    }
  } else if (params.frequency === "DAILY") {
    let cur = start;
    while (out.length < params.count) {
      cur = addDays(cur, 1);
      if (!params.isHoliday(cur)) out.push(nominalToRow(cur));
    }
  } else {
    const step = params.frequency === "WEEKLY" ? 7 : 14;
    for (let k = 1; k <= params.count; k++) out.push(nominalToRow(addDays(start, k * step)));
  }
  return out;
}

export interface LoanScheduleRow {
  installmentNo: number;
  dueDate: Date;
  billingYear: number;
  billingMonth: number;
  openingBalance: Decimal;
  principalDue: Decimal;
  interestDue: Decimal;
  totalDue: Decimal;
  closingBalance: Decimal;
}

export interface LoanScheduleResult {
  rows: LoanScheduleRow[];
  installmentAmount: Decimal; // EMI (reducing) or regular row total (flat)
  totalInterest: Decimal;
  totalPayable: Decimal;
}

function assertScheduleInvariant(rows: { principalDue: Decimal }[], principal: Decimal): void {
  const total = sum(rows.map((r) => r.principalDue));
  if (!total.eq(principal)) {
    throw new Error(`SCHEDULE_PRINCIPAL_DRIFT: Σ principal ${total.toFixed(2)} ≠ disbursed ${principal.toFixed(2)}`);
  }
  if (rows.some((r) => r.principalDue.isNegative())) {
    throw new Error("SCHEDULE_NEGATIVE_PRINCIPAL: rounding unit too coarse for this principal/tenure");
  }
}

export function generateLoanSchedule(params: {
  principal: MoneyInput;
  annualRatePercent: MoneyInput;
  installments: number;
  method: InterestMethod;
  disbursementDate: Date | string;
  isHoliday: HolidayChecker;
  frequency?: InstallmentFrequency;
  /** Flat-rate principal rounding: 2 dp (default) or whole Taka, per product setting. */
  roundingUnit?: "POISHA" | "TAKA";
  dueDay?: number;
}): LoanScheduleResult {
  const P = round2(params.principal);
  const n = params.installments;
  if (!P.gt(0)) throw new RangeError("LOAN_PRINCIPAL_MUST_BE_POSITIVE");
  if (!Number.isInteger(n) || n < 1) throw new RangeError("LOAN_INSTALLMENTS_INVALID");
  const frequency = params.frequency ?? "MONTHLY";
  const periodRate = percentToRate(params.annualRatePercent).div(PERIODS_PER_YEAR[frequency]);
  const dates = generateDueDates({
    disbursementDate: params.disbursementDate,
    count: n,
    frequency,
    isHoliday: params.isHoliday,
    dueDay: params.dueDay,
  });

  const rows: LoanScheduleRow[] = [];
  let balance = P;
  let installmentAmount: Decimal;

  if (params.method === "REDUCING_BALANCE") {
    installmentAmount = periodRate.isZero()
      ? round2(P.div(n))
      : round2(P.mul(periodRate).mul(periodRate.plus(1).pow(n)).div(periodRate.plus(1).pow(n).minus(1)));
    for (let k = 1; k <= n; k++) {
      const interestDue = round2(balance.mul(periodRate));
      const principalDue = k === n ? balance : Decimal.min(installmentAmount.minus(interestDue), balance);
      const closing = balance.minus(principalDue);
      rows.push({
        installmentNo: k,
        ...dates[k - 1]!,
        openingBalance: balance,
        principalDue,
        interestDue,
        totalDue: principalDue.plus(interestDue),
        closingBalance: closing,
      });
      balance = closing;
    }
  } else {
    const years = new Decimal(n).div(PERIODS_PER_YEAR[frequency]);
    const totalCharge = round2(P.mul(percentToRate(params.annualRatePercent)).mul(years));
    const regularPrincipal = params.roundingUnit === "TAKA" ? roundTaka(P.div(n)) : round2(P.div(n));
    const regularInterest = round2(totalCharge.div(n));
    installmentAmount = regularPrincipal.plus(regularInterest);
    for (let k = 1; k <= n; k++) {
      const last = k === n;
      const principalDue = last ? P.minus(regularPrincipal.mul(n - 1)) : regularPrincipal;
      const interestDue = last ? totalCharge.minus(regularInterest.mul(n - 1)) : regularInterest;
      const closing = balance.minus(principalDue);
      rows.push({
        installmentNo: k,
        ...dates[k - 1]!,
        openingBalance: balance,
        principalDue,
        interestDue,
        totalDue: principalDue.plus(interestDue),
        closingBalance: closing,
      });
      balance = closing;
    }
    if (!sum(rows.map((r) => r.interestDue)).eq(totalCharge)) throw new Error("SCHEDULE_INTEREST_DRIFT");
  }

  assertScheduleInvariant(rows, P);
  const totalInterest = sum(rows.map((r) => r.interestDue));
  return { rows, installmentAmount, totalInterest, totalPayable: P.plus(totalInterest) };
}

/** Monthly interest on actual outstanding principal for reducing-balance loans. */
export function monthlyInterestAccrual(principalOutstanding: MoneyInput, annualRatePercent: MoneyInput): Decimal {
  return round2(money(principalOutstanding).mul(percentToRate(annualRatePercent)).div(12));
}

export interface SettlementRowState {
  installmentNo: number;
  principalDue: MoneyInput;
  interestDue: MoneyInput;
  principalPaid: MoneyInput;
  interestPaid: MoneyInput;
  fineAssessed?: MoneyInput;
  finePaid?: MoneyInput;
}

/**
 * Early settlement at installment k: member owes all outstanding principal, unpaid interest on rows ≤ k,
 * and unpaid fines. With `applyRebate` (Manager-approved), unearned interest on rows > k is waived.
 */
export function earlySettlementQuote(params: {
  rows: readonly SettlementRowState[];
  settlementInstallmentNo: number;
  applyRebate: boolean;
}): { principalOutstanding: Decimal; interestPayable: Decimal; unpaidFines: Decimal; rebate: Decimal; totalPayable: Decimal } {
  let principalOutstanding = ZERO;
  let earnedInterest = ZERO;
  let futureInterest = ZERO;
  let unpaidFines = ZERO;
  for (const r of params.rows) {
    principalOutstanding = principalOutstanding.plus(money(r.principalDue).minus(money(r.principalPaid)));
    const unpaidInterest = Decimal.max(ZERO, money(r.interestDue).minus(money(r.interestPaid)));
    if (r.installmentNo <= params.settlementInstallmentNo) earnedInterest = earnedInterest.plus(unpaidInterest);
    else futureInterest = futureInterest.plus(unpaidInterest);
    unpaidFines = unpaidFines.plus(Decimal.max(ZERO, money(r.fineAssessed ?? 0).minus(money(r.finePaid ?? 0))));
  }
  const rebate = params.applyRebate ? futureInterest : ZERO;
  const interestPayable = params.applyRebate ? earnedInterest : earnedInterest.plus(futureInterest);
  return {
    principalOutstanding: round2(principalOutstanding),
    interestPayable: round2(interestPayable),
    unpaidFines: round2(unpaidFines),
    rebate: round2(rebate),
    totalPayable: round2(principalOutstanding.plus(interestPayable).plus(unpaidFines)),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Late fines (§8.2)
// ─────────────────────────────────────────────────────────────────────────────

/** Code 09: round((amountDue − amountPaid) × lateFeePerHundred / 100, 2). */
export function termDepositLateFine(params: {
  amountDue: MoneyInput;
  amountPaid: MoneyInput;
  lateFeePerHundred: MoneyInput;
}): Decimal {
  const overdue = Decimal.max(ZERO, money(params.amountDue).minus(money(params.amountPaid)));
  return round2(overdue.mul(money(params.lateFeePerHundred)).div(100));
}

/** Code 06: round((totalDue − (principalPaid + interestPaid)) × rate%, 2). */
export function loanLateFine(params: {
  totalDue: MoneyInput;
  principalPaid: MoneyInput;
  interestPaid: MoneyInput;
  fineRatePercent: MoneyInput;
}): Decimal {
  const overdue = Decimal.max(
    ZERO,
    money(params.totalDue).minus(money(params.principalPaid).plus(money(params.interestPaid))),
  );
  return round2(overdue.mul(percentToRate(params.fineRatePercent)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Asset Lease / Ijara (§7.5)
// ─────────────────────────────────────────────────────────────────────────────

export interface LeaseScheduleResult {
  netFinancedAmount: Decimal;
  totalMarkupProfit: Decimal;
  totalLeaseValue: Decimal;
  rentalAmount: Decimal;
  buyoutResidualAmount: Decimal;
  rows: {
    installmentNo: number;
    dueDate: Date;
    expectedPrincipal: Decimal;
    expectedProfit: Decimal;
    expectedTotal: Decimal;
  }[];
}

/**
 * Rental = round(TotalLeaseValue / N); principal share = round(NetFinanced / N); profit = rental − principal.
 * The final rental absorbs rounding so Σ principal = NetFinanced and Σ rental = TotalLeaseValue exactly.
 * The buyout residual is a separate transfer fee settled after the last rental.
 */
export function generateLeaseSchedule(params: {
  assetCost: MoneyInput;
  downPayment: MoneyInput;
  totalMarkupProfit: MoneyInput;
  totalRentals: number;
  buyoutResidualAmount?: MoneyInput;
  disbursementDate: Date | string;
  isHoliday: HolidayChecker;
  frequency?: InstallmentFrequency;
}): LeaseScheduleResult {
  const cost = round2(params.assetCost);
  const down = round2(params.downPayment);
  const markup = round2(params.totalMarkupProfit);
  const n = params.totalRentals;
  if (!cost.gt(0)) throw new RangeError("LEASE_ASSET_COST_MUST_BE_POSITIVE");
  if (down.isNegative() || !down.lt(cost)) throw new RangeError("LEASE_DOWN_PAYMENT_OUT_OF_RANGE");
  if (markup.isNegative()) throw new RangeError("LEASE_MARKUP_NEGATIVE");
  if (!Number.isInteger(n) || n < 1) throw new RangeError("LEASE_RENTALS_INVALID");

  const net = cost.minus(down);
  const total = net.plus(markup);
  const rental = round2(total.div(n));
  const principalShare = round2(net.div(n));
  const dates = generateDueDates({
    disbursementDate: params.disbursementDate,
    count: n,
    frequency: params.frequency ?? "MONTHLY",
    isHoliday: params.isHoliday,
  });

  const rows = dates.map((d, idx) => {
    const last = idx === n - 1;
    const expectedTotal = last ? total.minus(rental.mul(n - 1)) : rental;
    const expectedPrincipal = last ? net.minus(principalShare.mul(n - 1)) : principalShare;
    return {
      installmentNo: idx + 1,
      dueDate: d.dueDate,
      expectedPrincipal,
      expectedProfit: expectedTotal.minus(expectedPrincipal),
      expectedTotal,
    };
  });

  if (rows.some((r) => r.expectedProfit.isNegative() || r.expectedPrincipal.isNegative())) {
    throw new Error("LEASE_SCHEDULE_NEGATIVE_COMPONENT");
  }
  assertScheduleInvariant(rows.map((r) => ({ principalDue: r.expectedPrincipal })), net);

  return {
    netFinancedAmount: net,
    totalMarkupProfit: markup,
    totalLeaseValue: total,
    rentalAmount: rental,
    buyoutResidualAmount: round2(params.buyoutResidualAmount ?? 0),
    rows,
  };
}
