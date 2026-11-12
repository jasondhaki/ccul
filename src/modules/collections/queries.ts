/**
 * Read model for the 15-code counter terminal (docs/workflows_and_api_specification.md §5.2):
 * the member, a live summary, and per-code account options with F9 "Quick Fill" suggested dues.
 */
import { prisma } from "@/lib/db";
import { businessToday, daysInMonth, utcDate } from "@/lib/interest-calculator";
import { Decimal, money, sum, ZERO } from "@/lib/money";
import { buildMemberScopeWhere, buildReceiptScopeWhere, HttpError } from "@/lib/rbac";
import { RECEIPT_CODE_LIST, type ReceiptCode } from "@/lib/receipt-codes";
import type { SessionUser } from "@/types/auth";

export interface TerminalOption {
  subTypeKey: string;
  targetId: string | null;
  accountNumber: string | null;
  /** Scheduled amount due through the end of this month (or the unpaid fine). "0.00" when nothing is due. */
  suggestedDue: string;
}

const s = (d: Decimal) => d.toFixed(2);
const open = (due: Decimal.Value, paid: Decimal.Value) => Decimal.max(ZERO, money(due).minus(money(paid)));

/** Accepts a typed member number or a scanned ID-card QR (`CMCCUL:M:{memberNo}`). */
export function parseMemberNumber(raw: string): string {
  return raw.trim().replace(/^CMCCUL:M:/i, "");
}

export async function getTerminalContext(user: SessionUser, ref: { memberNumber?: string; memberId?: string }) {
  const where = ref.memberId ? { id: ref.memberId } : { memberNumber: parseMemberNumber(ref.memberNumber ?? "") };
  const today = businessToday();
  const monthEnd = utcDate(today.getUTCFullYear(), today.getUTCMonth() + 1, daysInMonth(today.getUTCFullYear(), today.getUTCMonth() + 1));
  const member = await prisma.member.findFirst({
    where: { AND: [where, buildMemberScopeWhere(user)] },
    select: {
      id: true,
      memberNumber: true,
      passbookNumber: true,
      fullNameEn: true,
      fullNameBn: true,
      churchName: true,
      mobileNumber: true,
      photoUrl: true,
      signatureUrl: true,
      status: true,
      shareAccount: { select: { id: true, accountNumber: true, totalBalance: true, lienLockedAmount: true, unpaidShareFine: true, lastDepositDate: true } },
      savingsAccounts: {
        where: { status: { not: "CLOSED" } },
        orderBy: { openedDate: "asc" },
        select: { id: true, accountNumber: true, currentBalance: true, lienLockedAmount: true, unpaidDepositFine: true, status: true },
      },
      termDeposits: {
        where: { status: { notIn: ["CLOSED", "MATURED"] } },
        orderBy: { accountNumber: "asc" },
        select: {
          id: true, accountNumber: true, schemeType: true, monthlyInstallment: true, principalDeposited: true, paidInstallmentsCount: true, totalInstallments: true,
          unpaidLateFine: true, consecutiveMissedCount: true, status: true,
          installmentSchedule: { where: { OR: [{ isPaid: false }, { finePaid: { lt: prisma.termInstallmentSchedule.fields.fineAssessed } }] }, select: { dueDate: true, amountDue: true, amountPaid: true, fineAssessed: true, finePaid: true } },
        },
      },
      fdrAccounts: { where: { status: { not: "CLOSED" } }, orderBy: { accountNumber: "asc" }, select: { id: true, accountNumber: true, principalAmount: true, status: true, maturityDate: true } },
      loans: {
        where: { lifecycleStatus: { in: ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] } },
        orderBy: { accountNumber: "asc" },
        select: {
          id: true, accountNumber: true, loanType: true, principalOutstanding: true, monthlyInstallmentAmt: true, unpaidLoanFine: true, lppfContributionPaid: true,
          lifecycleStatus: true, consecutiveMissedCount: true,
          repaymentSchedule: {
            where: { OR: [{ isPaid: false }, { finePaid: { lt: prisma.loanRepaymentSchedule.fields.fineAssessed } }] },
            orderBy: { dueDate: "asc" },
            select: { dueDate: true, principalDue: true, principalPaid: true, interestDue: true, interestPaid: true, totalDue: true, fineAssessed: true, finePaid: true },
          },
        },
      },
      leases: {
        where: { lifecycleStatus: { notIn: ["REJECTED", "REPOSSESSED"] }, ownershipStatus: "SAMITI_OWNED" },
        orderBy: { leaseNumber: "asc" },
        select: {
          id: true, leaseNumber: true, assetName: true, outstandingBalance: true, rentalAmount: true, downPayment: true, lifecycleStatus: true, buyoutResidualAmount: true,
          principalRecovered: true, profitEarned: true,
          rentalSchedule: { orderBy: { dueDate: "asc" }, select: { dueDate: true, expectedPrincipal: true, expectedProfit: true } },
        },
      },
    },
  });
  if (!member) throw new HttpError(404, "MEMBER_NOT_FOUND", "No member with that number.");

  const [fundedFdr, paidDown, paidBuyout] = await Promise.all([
    prisma.receiptLineItem.findMany({
      where: { subTypeKey: "FDR_DEPOSIT", targetSubAccountId: { in: member.fdrAccounts.map((f) => f.id) }, receipt: { status: "POSTED" } },
      select: { targetSubAccountId: true },
    }),
    prisma.receiptLineItem.findMany({
      where: { subTypeKey: "LEASE_DOWN_PAYMENT", targetSubAccountId: { in: member.leases.map((l) => l.id) }, receipt: { status: "POSTED" } },
      select: { targetSubAccountId: true },
    }),
    prisma.receiptLineItem.findMany({
      where: { subTypeKey: "LEASE_BUYOUT", targetSubAccountId: { in: member.leases.map((l) => l.id) }, receipt: { status: "POSTED" } },
      select: { targetSubAccountId: true },
    }),
  ]);
  const buyoutPaid = new Set(paidBuyout.map((r) => r.targetSubAccountId));
  const funded = new Set(fundedFdr.map((r) => r.targetSubAccountId));
  const downPaid = new Set(paidDown.map((r) => r.targetSubAccountId));

  const dueNow = <T extends { dueDate: Date }>(rows: T[]) => rows.filter((r) => r.dueDate <= monthEnd);
  const options = Object.fromEntries(RECEIPT_CODE_LIST.map((c) => [c, [] as TerminalOption[]])) as Record<ReceiptCode, TerminalOption[]>;
  const add = (code: ReceiptCode, subTypeKey: string, acc: { id: string; no: string } | null, due: Decimal = ZERO) =>
    options[code].push({ subTypeKey, targetId: acc?.id ?? null, accountNumber: acc?.no ?? null, suggestedDue: s(due) });

  const sh = member.shareAccount;
  if (sh) {
    add("01", "SHARE_DEPOSIT", { id: sh.id, no: sh.accountNumber });
    add("05", "SHARE_FINE", { id: sh.id, no: sh.accountNumber }, money(sh.unpaidShareFine));
  }

  const loans = member.loans.map((l) => {
    const rows = dueNow(l.repaymentSchedule);
    const fineRows = sum(l.repaymentSchedule.map((r) => open(r.fineAssessed, r.finePaid)));
    const next = l.repaymentSchedule.find((r) => open(r.principalDue, r.principalPaid).plus(open(r.interestDue, r.interestPaid)).gt(0));
    return {
      id: l.id,
      accountNumber: l.accountNumber,
      loanType: l.loanType,
      lifecycleStatus: l.lifecycleStatus,
      consecutiveMissedCount: l.consecutiveMissedCount,
      principalOutstanding: s(money(l.principalOutstanding)),
      lppfPaid: s(money(l.lppfContributionPaid)),
      principalDue: s(sum(rows.map((r) => open(r.principalDue, r.principalPaid)))),
      interestDue: s(sum(rows.map((r) => open(r.interestDue, r.interestPaid)))),
      fineDue: s(Decimal.min(money(l.unpaidLoanFine), fineRows)),
      nextKisti: next ? s(money(next.totalDue)) : "0.00",
      nextDueDate: next?.dueDate.toISOString() ?? null,
    };
  });
  for (const l of loans) {
    const acc = { id: l.id, no: l.accountNumber };
    if (l.loanType === "FDR_BACKED_LOAN") {
      add("13", "FDR_LOAN_PRINCIPAL", acc, money(l.principalDue));
      add("14", "FDR_LOAN_INTEREST", acc, money(l.interestDue));
    } else {
      add("02", "LOAN_PRINCIPAL", acc, money(l.principalDue));
      add("03", "LOAN_INTEREST", acc, money(l.interestDue));
    }
    add("04", "LPPF_CONTRIBUTION", acc);
    add("06", "LOAN_FINE", acc, money(l.fineDue));
  }

  for (const g of member.savingsAccounts) add("07", "GENERAL_SAVINGS_DEPOSIT", { id: g.id, no: g.accountNumber });

  const terms = member.termDeposits.map((t) => ({
    id: t.id,
    accountNumber: t.accountNumber,
    schemeType: t.schemeType,
    status: t.status,
    monthlyInstallment: s(money(t.monthlyInstallment)),
    principalDeposited: s(money(t.principalDeposited)),
    paidInstallmentsCount: t.paidInstallmentsCount,
    totalInstallments: t.totalInstallments,
    consecutiveMissedCount: t.consecutiveMissedCount,
    dueNow: s(sum(dueNow(t.installmentSchedule).map((r) => open(r.amountDue, r.amountPaid)))),
    fineDue: s(Decimal.min(money(t.unpaidLateFine), sum(t.installmentSchedule.map((r) => open(r.fineAssessed, r.finePaid))))),
  }));
  for (const t of terms) {
    add("08", t.schemeType === "MONTHLY_SAVINGS_SCHEME" ? "MSS_DEPOSIT" : "CESS_DEPOSIT", { id: t.id, no: t.accountNumber }, money(t.dueNow));
    add("09", "TERM_DEPOSIT_FINE", { id: t.id, no: t.accountNumber }, money(t.fineDue));
  }
  for (const g of member.savingsAccounts) add("09", "SAVINGS_FINE", { id: g.id, no: g.accountNumber }, money(g.unpaidDepositFine));

  for (const key of ["ADMISSION_FEE", "ADMISSION_FORM", "LOAN_FORM"]) add("10", key, null);
  add("11", "PASSBOOK_FEE", null);
  for (const f of member.fdrAccounts) if (f.status === "ACTIVE" && !funded.has(f.id)) add("11", "FDR_DEPOSIT", { id: f.id, no: f.accountNumber }, money(f.principalAmount));
  add("12", "DUPLICATE_PASSBOOK", null);
  add("12", "ID_CARD_FEE", null);
  add("13", "DEV_FUND", null);
  add("13", "CHEQUE_BOOK_FEE", null);
  add("14", "EDU_FUND", null);
  add("15", "MISC_INCOME", null);

  const leases = member.leases.map((l) => {
    // Rows hold one combined paidAmount, so dues are cumulative schedule-to-date minus what was recovered.
    const rows = dueNow(l.rentalSchedule);
    return {
      id: l.id,
      leaseNumber: l.leaseNumber,
      assetName: l.assetName,
      lifecycleStatus: l.lifecycleStatus,
      outstandingBalance: s(money(l.outstandingBalance)),
      rentalAmount: s(money(l.rentalAmount)),
      rentalPrincipalDue: s(open(sum(rows.map((r) => money(r.expectedPrincipal))), l.principalRecovered)),
      rentalProfitDue: s(open(sum(rows.map((r) => money(r.expectedProfit))), l.profitEarned)),
      downPaymentDue: downPaid.has(l.id) ? "0.00" : s(money(l.downPayment)),
      buyoutDue: l.lifecycleStatus === "SETTLED" && !buyoutPaid.has(l.id) ? s(money(l.buyoutResidualAmount)) : "0.00",
    };
  });
  for (const l of leases) {
    const acc = { id: l.id, no: l.leaseNumber };
    if (l.lifecycleStatus === "ACTIVE" || l.lifecycleStatus === "OVERDUE" || l.lifecycleStatus === "DEFAULTER") {
      add("15", "LEASE_RENTAL", acc, money(l.rentalPrincipalDue));
      add("15", "LEASE_PROFIT", acc, money(l.rentalProfitDue));
    }
    if (l.downPaymentDue !== "0.00" && l.lifecycleStatus !== "SETTLED") add("15", "LEASE_DOWN_PAYMENT", acc, money(l.downPaymentDue));
    if (l.buyoutDue !== "0.00") add("15", "LEASE_BUYOUT", acc, money(l.buyoutDue));
  }

  return {
    member: {
      id: member.id,
      memberNumber: member.memberNumber,
      passbookNumber: member.passbookNumber,
      fullNameEn: member.fullNameEn,
      fullNameBn: member.fullNameBn,
      churchName: member.churchName,
      mobileNumber: member.mobileNumber,
      photoUrl: member.photoUrl,
      signatureUrl: member.signatureUrl,
      status: member.status,
    },
    summary: {
      share: sh ? { accountNumber: sh.accountNumber, balance: s(money(sh.totalBalance)), lien: s(money(sh.lienLockedAmount)), unpaidFine: s(money(sh.unpaidShareFine)) } : null,
      savings: member.savingsAccounts.map((g) => ({ accountNumber: g.accountNumber, balance: s(money(g.currentBalance)), lien: s(money(g.lienLockedAmount)) })),
      terms,
      fdrs: member.fdrAccounts.map((f) => ({ accountNumber: f.accountNumber, principal: s(money(f.principalAmount)), status: f.status, funded: funded.has(f.id) })),
      loans,
      leases,
    },
    options,
  };
}
export type TerminalContext = Awaited<ReturnType<typeof getTerminalContext>>;

/** Letterhead fields for printed receipts / vouchers. */
export async function getPrintOrg() {
  const o = await prisma.systemSetting.findUnique({
    where: { id: "default" },
    select: { orgNameEn: true, orgNameBn: true, addressBn: true, phone: true, regNo: true, amendedRegNo: true, nextReceiptNumber: true },
  });
  return {
    nameEn: o?.orgNameEn ?? "Christian Mitobayee Co-operative Credit Union Ltd.",
    nameBn: o?.orgNameBn ?? "খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ",
    addressBn: o?.addressBn ?? "",
    phone: o?.phone ?? "01731402777",
    regNo: o?.regNo ?? "164/2001",
    amendedRegNo: o?.amendedRegNo ?? "69/2010",
    nextReceiptNumber: o?.nextReceiptNumber ?? 0,
  };
}

/** দৈনিক স্ক্রল বহি: receipts of one day by scroll number × codes 01–15. Reversed receipts are listed but not totalled. */
export async function getDailyScroll(user: SessionUser, date: Date) {
  const receipts = await prisma.collectionReceipt.findMany({
    where: { AND: [{ receiptDate: date }, buildReceiptScopeWhere(user)] },
    orderBy: { scrollNumber: "asc" },
    select: {
      id: true, scrollNumber: true, receiptNumber: true, paymentMode: true, status: true, totalAmount: true,
      member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } },
      collector: { select: { fullNameEn: true } },
      lineItems: { select: { rowCode: true, amount: true } },
    },
  });
  const totals = Object.fromEntries(RECEIPT_CODE_LIST.map((c) => [c, ZERO])) as Record<ReceiptCode, Decimal>;
  let grand = ZERO;
  let cash = ZERO;
  const rows = receipts.map((r) => {
    const byCode: Partial<Record<ReceiptCode, string>> = {};
    for (const code of RECEIPT_CODE_LIST) {
      const amt = sum(r.lineItems.filter((l) => l.rowCode === code).map((l) => money(l.amount)));
      if (amt.isZero()) continue;
      byCode[code] = s(amt);
      if (r.status === "POSTED") totals[code] = totals[code].plus(amt);
    }
    if (r.status === "POSTED") {
      grand = grand.plus(money(r.totalAmount));
      if (r.paymentMode === "CASH") cash = cash.plus(money(r.totalAmount));
    }
    return {
      id: r.id, scrollNumber: r.scrollNumber, receiptNumber: r.receiptNumber, paymentMode: r.paymentMode, status: r.status,
      memberNumber: r.member.memberNumber, memberNameEn: r.member.fullNameEn, memberNameBn: r.member.fullNameBn, collector: r.collector.fullNameEn,
      byCode, total: s(money(r.totalAmount)),
    };
  });
  return {
    date: date.toISOString().slice(0, 10),
    rows,
    totals: Object.fromEntries(RECEIPT_CODE_LIST.map((c) => [c, s(totals[c])])) as Record<ReceiptCode, string>,
    grandTotal: s(grand),
    cashTotal: s(cash),
  };
}
export type DailyScroll = Awaited<ReturnType<typeof getDailyScroll>>;
