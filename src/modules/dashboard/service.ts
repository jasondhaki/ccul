/**
 * Executive multi-horizon analytics (docs/workflows_and_api_specification.md §5.1, ui spec §4.1).
 * Read-only: every figure comes from POSTED receipts / vouchers and cached GL balances.
 */
import { prisma } from "@/lib/db";
import { toBengaliDigits } from "@/lib/formatters";
import { addDays, addMonths, daysInMonth, isoDate, utcDate } from "@/lib/interest-calculator";
import { Decimal, money, sum, ZERO } from "@/lib/money";
import { RECEIPT_CODE_LIST } from "@/lib/receipt-codes";
import { dispatchMemberSms, SmsTemplates } from "@/lib/sms-gateway";
import { HttpError } from "@/lib/rbac";
import en from "../../../locales/en.json";
import bn from "../../../locales/bn.json";
import type { Role } from "@prisma/client";

export const DASHBOARD_ROLES: readonly Role[] = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "TELLER", "AUDITOR"];
export const ALERT_SMS_ROLES: readonly Role[] = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT"];
export const HORIZONS = ["daily", "weekly", "monthly", "quarterly", "yearly"] as const;
export type Horizon = (typeof HORIZONS)[number];

/** Internal cash ↔ bank transfers are not a cash flow. */
const OUTFLOW_EXCLUDED = ["BANK_CONTRA"] as const;
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_BN = ["জানু", "ফেব্রু", "মার্চ", "এপ্রি", "মে", "জুন", "জুলা", "আগ", "সেপ্টে", "অক্টো", "নভে", "ডিসে"];

const s = (d: Decimal) => d.toFixed(2);
const bnd = (v: string | number) => toBengaliDigits(String(v));
/** Bangladesh business week starts Saturday (Friday is the weekend). */
export const weekStart = (d: Date) => addDays(d, -((d.getUTCDay() + 1) % 7));
const monthStart = (d: Date) => utcDate(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
const quarterStart = (d: Date) => utcDate(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3 + 1, 1);
const yearStart = (d: Date) => utcDate(d.getUTCFullYear(), 1, 1);

/** % change, 2 dp; null when the prior period had nothing to compare against. */
export function growthPercent(current: Decimal, prior: Decimal): string | null {
  return prior.isZero() ? null : s(current.minus(prior).div(prior).times(100));
}

interface Bucket { start: Date; end: Date; labelEn: string; labelBn: string }

/** X-axis buckets for each horizon, anchored on `date` (ui spec §4.1 Row 3). */
export function horizonBuckets(horizon: Horizon, date: Date): Bucket[] {
  const y = date.getUTCFullYear();
  const dayLabel = (d: Date) => ({ labelEn: `${MONTHS_EN[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, "0")}`, labelBn: `${bnd(d.getUTCDate())} ${MONTHS_BN[d.getUTCMonth()]}` });
  switch (horizon) {
    case "daily":
      return Array.from({ length: 30 }, (_, i) => { const d = addDays(date, i - 29); return { start: d, end: d, ...dayLabel(d) }; });
    case "weekly": {
      const ws = weekStart(date);
      return Array.from({ length: 12 }, (_, i) => { const st = addDays(ws, (i - 11) * 7); return { start: st, end: addDays(st, 6), ...dayLabel(st) }; });
    }
    case "monthly":
      return MONTHS_EN.map((m, i) => ({ start: utcDate(y, i + 1, 1), end: utcDate(y, i + 1, daysInMonth(y, i + 1)), labelEn: m, labelBn: MONTHS_BN[i]! }));
    case "quarterly":
      return [0, 1, 2, 3].map((q) => ({ start: utcDate(y, q * 3 + 1, 1), end: utcDate(y, q * 3 + 3, daysInMonth(y, q * 3 + 3)), labelEn: `Q${q + 1} ${y}`, labelBn: `${bnd(q + 1)}ম প্রান্তিক` }));
    case "yearly":
      return [4, 3, 2, 1, 0].map((k) => ({ start: utcDate(y - k, 1, 1), end: utcDate(y - k, 12, 31), labelEn: String(y - k), labelBn: bnd(y - k) }));
  }
}

/** Current period [start, date] the receipt-head breakdown covers for the active tab. */
function periodStart(horizon: Horizon, date: Date): Date {
  return { daily: date, weekly: weekStart(date), monthly: monthStart(date), quarterly: quarterStart(date), yearly: yearStart(date) }[horizon];
}

async function dailyFlows(from: Date, to: Date) {
  const [rc, pv] = await Promise.all([
    prisma.collectionReceipt.groupBy({ by: ["receiptDate"], where: { status: "POSTED", receiptDate: { gte: from, lte: to } }, _sum: { totalAmount: true }, _count: { _all: true } }),
    prisma.paymentVoucher.groupBy({ by: ["voucherDate"], where: { status: "POSTED", voucherDate: { gte: from, lte: to }, voucherType: { notIn: [...OUTFLOW_EXCLUDED] } }, _sum: { amount: true } }),
  ]);
  return {
    inflow: rc.map((r) => ({ date: r.receiptDate, amount: money(r._sum.totalAmount ?? 0), count: r._count._all })),
    outflow: pv.map((v) => ({ date: v.voucherDate, amount: money(v._sum.amount ?? 0) })),
  };
}

const within = (rows: { date: Date; amount: Decimal }[], from: Date, to: Date) =>
  sum(rows.filter((r) => r.date >= from && r.date <= to).map((r) => r.amount));

export async function getDashboardAnalytics(horizon: Horizon, date: Date) {
  const buckets = horizonBuckets(horizon, date);
  // One scan covers the chart window and every KPI window (prior week/month reach back ≤ 1 month).
  const scanFrom = new Date(Math.min(buckets[0]!.start.getTime(), addMonths(monthStart(date), -1).getTime(), yearStart(date).getTime(), addDays(weekStart(date), -7).getTime()));
  const scanTo = new Date(Math.max(buckets.at(-1)!.end.getTime(), date.getTime()));
  const from = periodStart(horizon, date);

  const [flows, codeRows, members, gl, settings, recent] = await Promise.all([
    dailyFlows(scanFrom, scanTo),
    prisma.receiptLineItem.groupBy({ by: ["rowCode"], where: { receipt: { status: "POSTED", receiptDate: { gte: from, lte: date } } }, _sum: { amount: true } }),
    prisma.member.count({ where: { status: "ACTIVE" } }),
    prisma.glAccount.findMany({ where: { code: { in: ["1010", "1020", "1030", "1040", "1045", "1050", "2020", "2030", "2035", "2040"] } }, select: { code: true, currentBalance: true } }),
    prisma.systemSetting.findUniqueOrThrow({ where: { id: "default" }, select: { defaulterMonthsThreshold: true } }),
    prisma.collectionReceipt.findMany({
      where: { receiptDate: date }, orderBy: { scrollNumber: "desc" }, take: 10,
      select: { id: true, receiptNumber: true, scrollNumber: true, totalAmount: true, paymentMode: true, status: true, createdAt: true, member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } } },
    }),
  ]);

  const { inflow, outflow } = flows;
  const glBal = (...codes: string[]) => sum(gl.filter((g) => codes.includes(g.code)).map((g) => money(g.currentBalance)));
  const ws = weekStart(date);
  const ms = monthStart(date);
  const prevMonthEnd = addMonths(date, -1); // clamps 31 Mar → 28/29 Feb
  const weekly = within(inflow, ws, date);
  const monthly = within(inflow, ms, date);

  const threshold = settings.defaulterMonthsThreshold;
  const monthEnd = utcDate(date.getUTCFullYear(), date.getUTCMonth() + 1, daysInMonth(date.getUTCFullYear(), date.getUTCMonth() + 1));
  const [loanDefaulters, tdDefaulters, defaulterLoans, defaulterTds, leaseDefaulters, maturingTds, maturingFdrs] = await Promise.all([
    prisma.loanAccount.count({ where: { lifecycleStatus: "DEFAULTER" } }),
    prisma.termDepositAccount.count({ where: { status: "DEFAULTER" } }),
    prisma.loanAccount.findMany({
      where: { lifecycleStatus: { in: ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] }, consecutiveMissedCount: { gte: threshold } },
      orderBy: [{ consecutiveMissedCount: "desc" }, { accountNumber: "asc" }], take: 15,
      select: { id: true, accountNumber: true, consecutiveMissedCount: true, principalOutstanding: true, member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true, mobileNumber: true } } },
    }),
    prisma.termDepositAccount.findMany({
      where: { status: { in: ["ACTIVE", "DEFAULTER"] }, consecutiveMissedCount: { gte: threshold } },
      orderBy: [{ consecutiveMissedCount: "desc" }, { accountNumber: "asc" }], take: 15,
      select: { id: true, accountNumber: true, consecutiveMissedCount: true, principalDeposited: true, member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true, mobileNumber: true } } },
    }),
    prisma.leaseAccount.count({ where: { lifecycleStatus: "DEFAULTER" } }),
    prisma.termDepositAccount.findMany({
      where: { status: "ACTIVE", maturityDate: { gte: ms, lte: monthEnd } }, orderBy: { maturityDate: "asc" },
      select: { id: true, accountNumber: true, schemeType: true, maturityDate: true, expectedMaturityAmount: true, member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } } },
    }),
    prisma.fdrAccount.findMany({
      where: { status: "ACTIVE", maturityDate: { gte: ms, lte: monthEnd } }, orderBy: { maturityDate: "asc" },
      select: { id: true, accountNumber: true, maturityDate: true, maturityAmount: true, member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } } },
    }),
  ]);

  const codeTotals = new Map(codeRows.map((r) => [r.rowCode, money(r._sum.amount ?? 0)]));
  const codeGrand = sum([...codeTotals.values()]);
  const labels = (code: string) => ({ labelEn: (en.receipt.codes as Record<string, string>)[code] ?? code, labelBn: (bn.receipt.codes as Record<string, string>)[code] ?? code });
  const today = inflow.filter((r) => r.date.getTime() === date.getTime());

  return {
    horizon,
    date: isoDate(date),
    kpiCards: {
      todayCollectionBdt: s(sum(today.map((r) => r.amount))),
      todayReceiptCount: today.reduce((n, r) => n + r.count, 0),
      weeklyCollectionBdt: s(weekly),
      weeklyGrowthPercent: growthPercent(weekly, within(inflow, addDays(ws, -7), addDays(date, -7))),
      monthlyCollectionBdt: s(monthly),
      monthlyGrowthPercent: growthPercent(monthly, within(inflow, addMonths(ms, -1), prevMonthEnd)),
      quarterlyCollectionBdt: s(within(inflow, quarterStart(date), date)),
      quarterLabel: `Q${Math.floor(date.getUTCMonth() / 3) + 1}`,
      yearlyCollectionBdt: s(within(inflow, yearStart(date), date)),
      activeMembersCount: members,
      totalSavingsLiabilityBdt: s(glBal("2020", "2030", "2035", "2040")),
      totalLoanPortfolioBdt: s(glBal("1040", "1045", "1050")),
      activeDefaultersCount: loanDefaulters + tdDefaulters + leaseDefaulters,
      cashInHandBdt: s(glBal("1010")),
      cashAtBankAndMfsBdt: s(glBal("1020", "1030")),
    },
    timeSeries: buckets.map((b) => {
      const c = within(inflow, b.start, b.end);
      const o = within(outflow, b.start, b.end);
      return { labelEn: b.labelEn, labelBn: b.labelBn, collectionsBdt: s(c), disbursementsAndWithdrawalsBdt: s(o), netCashflowBdt: s(c.minus(o)) };
    }),
    breakdownFrom: isoDate(from),
    receiptCodeBreakdown: RECEIPT_CODE_LIST.filter((c) => codeTotals.get(c)?.gt(0)).map((c) => ({
      rowCode: c, ...labels(c), amountBdt: s(codeTotals.get(c)!),
      percentage: s(codeTotals.get(c)!.div(codeGrand).times(100)),
    })),
    recentReceipts: recent.map((r) => ({
      id: r.id, receiptNumber: r.receiptNumber, scrollNumber: r.scrollNumber, totalAmount: s(money(r.totalAmount)), paymentMode: r.paymentMode, status: r.status,
      createdAt: r.createdAt.toISOString(), memberNumber: r.member.memberNumber, memberNameEn: r.member.fullNameEn, memberNameBn: r.member.fullNameBn,
    })),
    urgentAlerts: {
      defaulters: [
        ...defaulterLoans.map((l) => ({ kind: "LOAN" as const, id: l.id, accountNumber: l.accountNumber, missedMonths: l.consecutiveMissedCount, balanceBdt: s(money(l.principalOutstanding)), ...who(l.member) })),
        ...defaulterTds.map((t) => ({ kind: "TERM_DEPOSIT" as const, id: t.id, accountNumber: t.accountNumber, missedMonths: t.consecutiveMissedCount, balanceBdt: s(money(t.principalDeposited)), ...who(t.member) })),
      ].sort((a, b) => b.missedMonths - a.missedMonths || a.accountNumber.localeCompare(b.accountNumber)),
      maturingAccountsThisMonth: [
        ...maturingTds.map((t) => ({ kind: t.schemeType === "CHILD_EDUCATION_SAVINGS" ? "CESS" as const : "DPS" as const, id: t.id, accountNumber: t.accountNumber, maturityDate: isoDate(t.maturityDate), amountBdt: s(money(t.expectedMaturityAmount)), ...who(t.member) })),
        ...maturingFdrs.map((f) => ({ kind: "FDR" as const, id: f.id, accountNumber: f.accountNumber, maturityDate: isoDate(f.maturityDate), amountBdt: s(money(f.maturityAmount)), ...who(f.member) })),
      ].sort((a, b) => a.maturityDate.localeCompare(b.maturityDate)),
    },
  };
}
export type DashboardAnalytics = Awaited<ReturnType<typeof getDashboardAnalytics>>;

function who(m: { memberNumber: string; fullNameEn: string; fullNameBn: string; mobileNumber?: string }) {
  return { memberNumber: m.memberNumber, memberNameEn: m.fullNameEn, memberNameBn: m.fullNameBn, ...(m.mobileNumber ? { mobileNumber: m.mobileNumber } : {}) };
}

/** One-click watchlist SMS (`[📲 Send SMS Alert]`). Same template and overdue maths as the nightly defaulter job. */
export async function sendDefaulterSmsAlert(kind: "LOAN" | "TERM_DEPOSIT", id: string, asOf: Date) {
  const settings = await prisma.systemSetting.findUniqueOrThrow({ where: { id: "default" }, select: { phone: true, defaulterMonthsThreshold: true } });
  const memberSel = { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true, mobileNumber: true } } as const;
  let acct: { accountNumber: string; missed: number; totalDue: Decimal; member: { id: string; memberNumber: string; fullNameEn: string; fullNameBn: string; mobileNumber: string } } | null = null;
  if (kind === "LOAN") {
    const l = await prisma.loanAccount.findUnique({
      where: { id },
      select: { accountNumber: true, consecutiveMissedCount: true, unpaidLoanFine: true, member: memberSel, repaymentSchedule: { where: { isPaid: false, status: { not: "WAIVED" }, dueDate: { lt: asOf } }, select: { totalDue: true, principalPaid: true, interestPaid: true } } },
    });
    if (l) acct = { accountNumber: l.accountNumber, missed: l.consecutiveMissedCount, member: l.member, totalDue: sum(l.repaymentSchedule.map((r) => money(r.totalDue).minus(money(r.principalPaid)).minus(money(r.interestPaid)))).plus(money(l.unpaidLoanFine)) };
  } else {
    const t = await prisma.termDepositAccount.findUnique({
      where: { id },
      select: { accountNumber: true, consecutiveMissedCount: true, unpaidLateFine: true, member: memberSel, installmentSchedule: { where: { isPaid: false, dueDate: { lt: asOf } }, select: { amountDue: true, amountPaid: true } } },
    });
    if (t) acct = { accountNumber: t.accountNumber, missed: t.consecutiveMissedCount, member: t.member, totalDue: sum(t.installmentSchedule.map((r) => money(r.amountDue).minus(money(r.amountPaid)))).plus(money(t.unpaidLateFine)) };
  }
  if (!acct) throw new HttpError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
  if (acct.missed < settings.defaulterMonthsThreshold) throw new HttpError(422, "NOT_IN_DEFAULT", "Account is below the defaulter threshold.");
  const m = acct.member;
  const msg = SmsTemplates.defaulterNotice({ nameBn: m.fullNameBn, nameEn: m.fullNameEn, memberNo: m.memberNumber, accountNo: acct.accountNumber, missedMonths: acct.missed, totalDueBdt: Decimal.max(ZERO, acct.totalDue).toFixed(2), phone: settings.phone });
  const status = await dispatchMemberSms({ memberId: m.id, recipientPhone: m.mobileNumber, messageBn: msg.bn, messageEn: msg.en, triggerReason: "DEFAULTER_3_MONTHS" });
  return { status, accountNumber: acct.accountNumber };
}
