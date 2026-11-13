import { Prisma, type MemberStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { normalizeBengaliDigits } from "@/lib/formatters";
import { halfYearSavingsInterest, savingsMaxWithdrawable, type HalfYearPeriod } from "@/lib/interest-calculator";
import { money, sum } from "@/lib/money";
import { buildMemberScopeWhere, HttpError } from "@/lib/rbac";
import type { SessionUser } from "@/types/auth";

/** Turns free text into a Member filter: member/passbook/mobile/NID/account number or EN/BN name. */
export function memberSearchWhere(raw: string): Prisma.MemberWhereInput {
  const q = normalizeBengaliDigits(raw).trim();
  if (!q) return {};
  const up = q.toUpperCase();
  const digitsOnly = q.replace(/[\s-]/g, "");
  const or: Prisma.MemberWhereInput[] = [
    { memberNumber: { equals: up } },
    { memberNumber: { startsWith: up } },
    { passbookNumber: { equals: q, mode: "insensitive" } },
    { fullNameEn: { contains: q, mode: "insensitive" } },
    { fullNameBn: { contains: q } },
  ];
  if (/^\d{4,}$/.test(digitsOnly)) {
    or.push({ mobileNumber: { contains: digitsOnly } }, { secondaryPhone: { contains: digitsOnly } }, { nidOrBirthCertNo: { startsWith: digitsOnly } });
  }
  if (/^[A-Z]{2,5}-/.test(up)) {
    or.push(
      { shareAccount: { accountNumber: { startsWith: up } } },
      { savingsAccounts: { some: { accountNumber: { startsWith: up } } } },
      { termDeposits: { some: { accountNumber: { startsWith: up } } } },
      { fdrAccounts: { some: { accountNumber: { startsWith: up } } } },
      { loans: { some: { accountNumber: { startsWith: up } } } },
      { leases: { some: { leaseNumber: { startsWith: up } } } },
    );
  }
  return { OR: or };
}

const listSelect = {
  id: true,
  memberNumber: true,
  passbookNumber: true,
  fullNameEn: true,
  fullNameBn: true,
  mobileNumber: true,
  churchName: true,
  status: true,
  photoUrl: true,
  area: { select: { areaCode: true } },
} satisfies Prisma.MemberSelect;

export type MemberListRow = Prisma.MemberGetPayload<{ select: typeof listSelect }>;

/** Numeric member numbers sort numerically ("999" before "1042"), then text ones. */
const orderMembers = (rows: MemberListRow[]) =>
  rows.sort((a, b) => {
    const na = /^\d+$/.test(a.memberNumber) ? Number(a.memberNumber) : Infinity;
    const nb = /^\d+$/.test(b.memberNumber) ? Number(b.memberNumber) : Infinity;
    return na - nb || a.memberNumber.localeCompare(b.memberNumber);
  });

export async function searchMembers(
  user: SessionUser,
  opts: { q?: string; status?: MemberStatus; areaId?: string; page?: number; pageSize?: number },
): Promise<{ rows: MemberListRow[]; total: number }> {
  const pageSize = Math.min(opts.pageSize ?? 50, 200);
  const page = Math.max(1, opts.page ?? 1);
  const where: Prisma.MemberWhereInput = {
    AND: [buildMemberScopeWhere(user), memberSearchWhere(opts.q ?? ""), opts.status ? { status: opts.status } : {}, opts.areaId ? { areaId: opts.areaId } : {}],
  };
  const [all, total] = await Promise.all([prisma.member.findMany({ where, select: listSelect }), prisma.member.count({ where })]);
  return { rows: orderMembers(all).slice((page - 1) * pageSize, page * pageSize), total };
}

/** Ctrl+K omni-search: exact member number first, then the rest; at most `limit` hits. */
export async function lookupMembers(user: SessionUser, q: string, limit = 8): Promise<MemberListRow[]> {
  if (!normalizeBengaliDigits(q).trim()) return [];
  const rows = await prisma.member.findMany({
    where: { AND: [buildMemberScopeWhere(user), memberSearchWhere(q)] },
    select: listSelect,
    take: 50,
  });
  const exact = normalizeBengaliDigits(q).trim().toUpperCase();
  return orderMembers(rows)
    .sort((a, b) => Number(b.memberNumber === exact) - Number(a.memberNumber === exact))
    .slice(0, limit);
}

/** Full 360° profile, scoped: a Field Officer gets 404 for members outside their portfolio. */
export async function getMemberProfile(user: SessionUser, id: string) {
  const member = await prisma.member.findFirst({
    where: { AND: [{ id }, buildMemberScopeWhere(user)] },
    include: {
      area: { select: { areaCode: true, nameEn: true, nameBn: true } },
      assignedOfficer: { select: { fullNameEn: true, fullNameBn: true, username: true, phone: true } },
      nominees: { orderBy: { sharePercentage: "desc" } },
      shareAccount: true,
      savingsAccounts: { orderBy: { openedDate: "asc" } },
      termDeposits: { orderBy: { startDate: "asc" } },
      fdrAccounts: { orderBy: { startDate: "asc" } },
      loans: {
        where: { lifecycleStatus: { not: "DRAFT" } },
        orderBy: { applicationDate: "desc" },
        include: {
          guarantors: { include: { guarantorMember: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true } } } },
          repaymentSchedule: { orderBy: { installmentNo: "asc" } },
        },
      },
      leases: { orderBy: { createdAt: "desc" }, include: { rentalSchedule: { orderBy: { installmentNo: "asc" } } } },
      guaranteesGiven: {
        where: { OR: [{ relationship: null }, { relationship: { not: "SELF" } }] }, // own pledges show on the loan itself
        orderBy: { createdAt: "desc" },
        include: {
          loanAccount: {
            select: {
              id: true,
              accountNumber: true,
              principalOutstanding: true,
              lifecycleStatus: true,
              status: true,
              member: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true } },
            },
          },
        },
      },
    },
  });
  if (!member) throw new HttpError(404, "NOT_FOUND", "Member not found.");
  return member;
}
export type MemberProfile = Awaited<ReturnType<typeof getMemberProfile>>;

/** Current half-year 5th-to-month-end minimum-balance tracker for a savings account. */
export async function savingsHalfYearTracker(savingsAccountId: string, annualRatePercent: Prisma.Decimal, today = new Date()) {
  const year = today.getUTCFullYear();
  const period: HalfYearPeriod = today.getUTCMonth() < 6 ? "JAN_JUN" : "JUL_DEC";
  const start = new Date(Date.UTC(year, period === "JAN_JUN" ? 0 : 6, 1));
  const end = new Date(Date.UTC(year, period === "JAN_JUN" ? 6 : 12, 0));
  const [opening, snapshots] = await Promise.all([
    prisma.savingsDailyBalance.findFirst({ where: { savingsAccountId, balanceDate: { lt: start } }, orderBy: { balanceDate: "desc" }, select: { closingBalance: true } }),
    prisma.savingsDailyBalance.findMany({ where: { savingsAccountId, balanceDate: { gte: start, lte: end } }, select: { balanceDate: true, closingBalance: true } }),
  ]);
  const result = halfYearSavingsInterest({
    year,
    period,
    openingBalance: opening?.closingBalance ?? 0,
    snapshots: snapshots.map((s) => ({ date: s.balanceDate, closingBalance: s.closingBalance })),
    annualRatePercent,
  });
  const currentMonth = today.getUTCMonth() + 1;
  return {
    period,
    year,
    months: result.months.map((m) => ({
      month: m.month,
      minimumBalance: m.minimumBalance.toFixed(2),
      interest: m.interest.toFixed(2),
      provisional: m.month >= currentMonth, // month not yet complete
      future: m.month > currentMonth,
    })),
    projectedInterest: result.interestAmount.toFixed(2),
  };
}

export function maxWithdrawableFor(acc: { currentBalance: Prisma.Decimal; lienLockedAmount: Prisma.Decimal; unpaidDepositFine: Prisma.Decimal }) {
  return savingsMaxWithdrawable(acc).toFixed(2);
}

export interface PassbookRow {
  id: string;
  date: string;
  voucherNo: string;
  rowCode: string | null;
  transactionType: string;
  accountType: string;
  accountNo: string;
  debit: string;
  credit: string;
  balanceAfter: string;
  paymentMethod: string;
  remarks: string | null;
}

/** GET /api/members/[id]/passbook — chronological sub-ledger across every account of the member. */
export async function getPassbook(user: SessionUser, memberId: string, opts: { accountNo?: string; from?: Date; to?: Date } = {}): Promise<PassbookRow[]> {
  const visible = await prisma.member.count({ where: { AND: [{ id: memberId }, buildMemberScopeWhere(user)] } });
  if (!visible) throw new HttpError(404, "NOT_FOUND", "Member not found.");
  const rows = await prisma.subLedgerTransaction.findMany({
    where: {
      memberId,
      ...(opts.accountNo ? { referenceAccountNo: opts.accountNo } : {}),
      ...(opts.from || opts.to ? { createdAt: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lt: new Date(opts.to.getTime() + 86_400_000) } : {}) } } : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 5000,
  });
  return rows.map((r) => ({
    id: r.id,
    date: r.createdAt.toISOString(),
    voucherNo: r.voucherNo,
    rowCode: r.rowCode,
    transactionType: r.transactionType,
    accountType: r.referenceAccountType,
    accountNo: r.referenceAccountNo,
    debit: r.debitAmount.toFixed(2),
    credit: r.creditAmount.toFixed(2),
    balanceAfter: r.balanceAfter.toFixed(2),
    paymentMethod: r.paymentMethod,
    remarks: r.remarks,
  }));
}

export interface MemberBalances {
  share: string;
  savings: string;
  deposits: string; // live MSS/CESS principal + FDR principal
  loanOutstanding: string;
}

/** Headline balances for one directory page (ids are already scope-filtered by searchMembers). */
export async function memberBalances(ids: string[]): Promise<Record<string, MemberBalances>> {
  if (ids.length === 0) return {};
  const live = { status: { notIn: ["CLOSED", "MATURED"] as ("CLOSED" | "MATURED")[] } };
  const rows = await prisma.member.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      shareAccount: { select: { totalBalance: true } },
      savingsAccounts: { select: { currentBalance: true } },
      termDeposits: { where: live, select: { principalDeposited: true } },
      fdrAccounts: { where: live, select: { principalAmount: true } },
      loans: { where: { lifecycleStatus: { in: ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] } }, select: { principalOutstanding: true } },
    },
  });
  return Object.fromEntries(rows.map((m) => [m.id, {
    share: money(m.shareAccount?.totalBalance ?? 0).toFixed(2),
    savings: sum(m.savingsAccounts.map((s) => s.currentBalance)).toFixed(2),
    deposits: sum([...m.termDeposits.map((t) => t.principalDeposited), ...m.fdrAccounts.map((f) => f.principalAmount)]).toFixed(2),
    loanOutstanding: sum(m.loans.map((l) => l.principalOutstanding)).toFixed(2),
  }]));
}

/** Dropdown data for the enrollment and edit forms. */
export async function enrollmentFormOptions() {
  const [areas, officers, churches] = await Promise.all([
    prisma.areaCenter.findMany({ where: { isActive: true }, orderBy: { areaCode: "asc" }, select: { id: true, areaCode: true, nameEn: true, nameBn: true, churchName: true } }),
    prisma.user.findMany({ where: { role: "FIELD_OFFICER", status: "ACTIVE" }, orderBy: { username: "asc" }, select: { id: true, username: true, fullNameEn: true, fullNameBn: true, assignedAreaId: true } }),
    prisma.member.findMany({ distinct: ["churchName"], select: { churchName: true }, orderBy: { churchName: "asc" } }),
  ]);
  const churchNames = Array.from(new Set([...areas.map((a) => a.churchName), ...churches.map((c) => c.churchName)])).sort();
  return { areas, officers, churchNames };
}
