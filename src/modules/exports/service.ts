/**
 * One-click committee/auditor `.xlsx` exports (docs/architecture_and_infrastructure_specification.md §5.2).
 * Amounts are computed with Decimal and only converted to Excel numbers at the cell, so the sheet's
 * own SUM()s work; every money column uses a lakh/crore number format.
 */
import type { Role } from "@prisma/client";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { businessToday, daysInMonth, isoDate, utcDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { HttpError } from "@/lib/rbac";
import { RECEIPT_CODE_LIST } from "@/lib/receipt-codes";
import { getBalanceSheet, getIncomeExpenditure, getTrialBalance } from "@/modules/accounting/statements";

export const EXPORT_ROLES: readonly Role[] = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "AUDITOR"];
export const EXPORT_KINDS = ["members", "schemes", "loans", "ledger"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

const LAKH_FMT = '[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;##,##0.00';
const n = (v: { toString(): string } | null | undefined) => (v == null ? 0 : Number(money(v).toFixed(2))); // Excel cell value only
const d = (v: Date | null | undefined) => (v ? isoDate(v).split("-").reverse().join("-") : ""); // DD-MM-YYYY

interface Col { header: string; key: string; width?: number; money?: boolean }

function addSheet(wb: ExcelJS.Workbook, name: string, title: string, cols: Col[], rows: Record<string, unknown>[], totals = true) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 2 }], pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.mergeCells(1, 1, 1, cols.length);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { bold: true, size: 13, color: { argb: "FF1E3A8A" } };
  ws.columns = cols.map((c) => ({ key: c.key, width: c.width ?? (c.money ? 16 : 18) }));
  const header = ws.getRow(2);
  cols.forEach((c, i) => (header.getCell(i + 1).value = c.header));
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  header.alignment = { wrapText: true, vertical: "middle" };
  for (const r of rows) ws.addRow(r);
  cols.forEach((c, i) => { if (c.money) ws.getColumn(i + 1).numFmt = LAKH_FMT; });
  if (totals && rows.length > 0 && cols.some((c) => c.money)) {
    const last = ws.rowCount;
    const tr = ws.addRow({});
    tr.getCell(1).value = "Total / মোট";
    cols.forEach((c, i) => {
      if (!c.money) return;
      const L = ws.getColumn(i + 1).letter;
      tr.getCell(i + 1).value = { formula: `SUM(${L}3:${L}${last})` };
    });
    tr.font = { bold: true };
    tr.border = { top: { style: "thin" } };
  }
  return ws;
}

function workbook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = "CMCCUL Core Banking";
  wb.created = new Date();
  return wb;
}

async function membersWorkbook() {
  const members = await prisma.member.findMany({
    orderBy: { memberNumber: "asc" },
    select: {
      memberNumber: true, passbookNumber: true, fullNameEn: true, fullNameBn: true, churchName: true, mobileNumber: true, nidOrBirthCertNo: true, status: true, admissionDate: true,
      shareAccount: { select: { totalShares: true, totalBalance: true, lienLockedAmount: true } },
      savingsAccounts: { select: { currentBalance: true, lienLockedAmount: true } },
    },
  });
  const wb = workbook();
  addSheet(wb, "Members", "CMCCUL — Full Member & Share Directory / সদস্য ও শেয়ার তালিকা", [
    { header: "Member No / সদস্য নং", key: "no", width: 12 }, { header: "Passbook No", key: "pb", width: 12 },
    { header: "Name (EN)", key: "en", width: 26 }, { header: "নাম (বাংলা)", key: "bn", width: 26 }, { header: "Parish / মণ্ডলী", key: "church", width: 20 },
    { header: "Phone", key: "phone", width: 14 }, { header: "NID / Birth Cert", key: "nid", width: 20 }, { header: "Status", key: "status", width: 11 }, { header: "Admitted", key: "adm", width: 12 },
    { header: "Shares", key: "shares", width: 9 }, { header: "Share Balance", key: "share", money: true }, { header: "General Savings", key: "sav", money: true }, { header: "Lien Locked", key: "lien", money: true },
  ], members.map((m) => ({
    no: m.memberNumber, pb: m.passbookNumber ?? "", en: m.fullNameEn, bn: m.fullNameBn, church: m.churchName, phone: m.mobileNumber, nid: m.nidOrBirthCertNo ?? "", status: m.status, adm: d(m.admissionDate),
    shares: m.shareAccount?.totalShares ?? 0,
    share: n(m.shareAccount?.totalBalance),
    sav: m.savingsAccounts.reduce((t, s) => t + n(s.currentBalance), 0),
    lien: n(m.shareAccount?.lienLockedAmount) + m.savingsAccounts.reduce((t, s) => t + n(s.lienLockedAmount), 0),
  })));
  return { wb, fileName: "CMCCUL-Members-Shares.xlsx" };
}

async function schemesWorkbook() {
  const live = { status: { notIn: ["CLOSED", "MATURED"] as ("CLOSED" | "MATURED")[] } };
  const [tds, fdrs] = await Promise.all([
    prisma.termDepositAccount.findMany({ where: live, orderBy: { accountNumber: "asc" }, include: { member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } } } }),
    prisma.fdrAccount.findMany({ where: live, orderBy: { accountNumber: "asc" }, include: { member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } } } }),
  ]);
  const wb = workbook();
  const tdCols = (child: boolean) => [
    { header: "Account No", key: "acc", width: 16 }, { header: "Member No", key: "no", width: 11 }, { header: "Name", key: "name", width: 26 }, { header: "নাম", key: "bn", width: 26 },
    ...(child ? [{ header: "Child", key: "child", width: 18 }] : []), { header: "Monthly Kisti", key: "kisti", money: true }, { header: "Paid / Total", key: "paid", width: 11 }, { header: "Missed", key: "missed", width: 8 },
    { header: "Principal Deposited", key: "principal", money: true }, { header: "Start", key: "start", width: 12 }, { header: "Maturity", key: "maturity", width: 12 },
    { header: "Expected Payout", key: "payout", money: true }, { header: "Unpaid Fine", key: "fine", money: true }, { header: "Status", key: "status", width: 11 },
  ];
  const tdRows = (type: string) => tds.filter((t) => t.schemeType === type).map((t) => ({
    acc: t.accountNumber, no: t.member.memberNumber, name: t.member.fullNameEn, bn: t.member.fullNameBn, child: t.childFullName ?? "",
    kisti: n(t.monthlyInstallment), paid: `${t.paidInstallmentsCount}/${t.totalInstallments}`, missed: t.consecutiveMissedCount,
    principal: n(t.principalDeposited), start: d(t.startDate), maturity: d(t.maturityDate), payout: n(t.expectedMaturityAmount), fine: n(t.unpaidLateFine), status: t.status,
  }));
  addSheet(wb, "DPS", "Active DPS (Monthly Savings Scheme) Register / ডিপিএস (মাসিক সঞ্চয় প্রকল্প)", tdCols(false), tdRows("MONTHLY_SAVINGS_SCHEME"));
  addSheet(wb, "CESS", "Active Child Education Savings Scheme Register / শিশু শিক্ষা সঞ্চয়ী প্রকল্প", tdCols(true), tdRows("CHILD_EDUCATION_SAVINGS"));
  addSheet(wb, "FDR", "Active Fixed Deposit (FDR) Register / স্থায়ী আমানত", [
    { header: "Account No", key: "acc", width: 16 }, { header: "Member No", key: "no", width: 11 }, { header: "Name", key: "name", width: 26 }, { header: "নাম", key: "bn", width: 26 },
    { header: "Principal", key: "principal", money: true }, { header: "Rate %", key: "rate", width: 8 }, { header: "Months", key: "months", width: 8 }, { header: "Payout", key: "mode", width: 14 },
    { header: "Start", key: "start", width: 12 }, { header: "Maturity", key: "maturity", width: 12 }, { header: "Maturity Amount", key: "amt", money: true }, { header: "Loan Lien", key: "lien", width: 9 }, { header: "Status", key: "status", width: 11 },
  ], fdrs.map((f) => ({
    acc: f.accountNumber, no: f.member.memberNumber, name: f.member.fullNameEn, bn: f.member.fullNameBn, principal: n(f.principalAmount), rate: f.interestRate.toString(), months: f.tenureMonths,
    mode: f.payoutMode, start: d(f.startDate), maturity: d(f.maturityDate), amt: n(f.maturityAmount), lien: f.lienLockedForLoan ? "YES" : "", status: f.status,
  })));
  return { wb, fileName: "CMCCUL-DPS-CESS-FDR.xlsx" };
}

async function loansWorkbook() {
  const loans = await prisma.loanAccount.findMany({
    where: { lifecycleStatus: { in: ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"] } },
    orderBy: [{ consecutiveMissedCount: "desc" }, { accountNumber: "asc" }],
    include: {
      member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true, mobileNumber: true } },
      guarantors: { select: { guarantorName: true, guarantorPhone: true, pledgedShareAmount: true, pledgedSavingsAmt: true, isLienActive: true } },
    },
  });
  const wb = workbook();
  addSheet(wb, "Loans", "Active Loans & Defaulters Register / চলমান ঋণ ও খেলাপি তালিকা", [
    { header: "Account No", key: "acc", width: 16 }, { header: "Type", key: "type", width: 14 }, { header: "Member No", key: "no", width: 11 }, { header: "Name", key: "name", width: 24 }, { header: "নাম", key: "bn", width: 24 },
    { header: "Phone", key: "phone", width: 13 }, { header: "Disbursed", key: "disb", width: 12 }, { header: "Principal Disbursed", key: "principal", money: true }, { header: "Outstanding", key: "out", money: true },
    { header: "Accrued Interest", key: "int", money: true }, { header: "Unpaid Fine", key: "fine", money: true }, { header: "Missed Months", key: "missed", width: 9 },
    { header: "Status", key: "status", width: 12 }, { header: "Guarantors / জামিনদার", key: "g", width: 50 },
  ], loans.map((l) => ({
    acc: l.accountNumber, type: l.loanType, no: l.member.memberNumber, name: l.member.fullNameEn, bn: l.member.fullNameBn, phone: l.member.mobileNumber, disb: d(l.disbursementDate),
    principal: n(l.principalDisbursed), out: n(l.principalOutstanding), int: n(l.accruedInterest), fine: n(l.unpaidLoanFine), missed: l.consecutiveMissedCount, status: l.lifecycleStatus,
    g: l.guarantors.map((g) => `${g.guarantorName} (${g.guarantorPhone}) lien ${money(g.pledgedShareAmount).plus(g.pledgedSavingsAmt).toFixed(2)}${g.isLienActive ? "" : " released"}`).join("; "),
  })));
  return { wb, fileName: "CMCCUL-Loans-Defaulters.xlsx" };
}

async function ledgerWorkbook(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, "INVALID_MONTH", "month must be YYYY-MM.");
  const [y, m] = month.split("-").map(Number) as [number, number];
  const from = utcDate(y, m, 1);
  const to = utcDate(y, m, daysInMonth(y, m));
  const [receipts, vouchers, tb, ie, bs] = await Promise.all([
    prisma.collectionReceipt.findMany({ where: { status: "POSTED", receiptDate: { gte: from, lte: to } }, select: { receiptDate: true, totalAmount: true, lineItems: { select: { rowCode: true, amount: true } } } }),
    prisma.paymentVoucher.findMany({ where: { voucherDate: { gte: from, lte: to } }, orderBy: [{ voucherDate: "asc" }, { voucherNumber: "asc" }], select: { voucherNumber: true, voucherDate: true, voucherType: true, payeeName: true, amount: true, debitGlCode: true, creditGlCode: true, narration: true, status: true } }),
    getTrialBalance(to),
    getIncomeExpenditure(from, to),
    getBalanceSheet(to),
  ]);
  const wb = workbook();

  // Sheet 1 — daily scroll matrix (rows = days, columns = codes 01–15)
  const byDay = new Map<string, Record<string, ReturnType<typeof money>>>();
  for (const r of receipts) {
    const key = isoDate(r.receiptDate);
    const row = byDay.get(key) ?? {};
    for (const li of r.lineItems) row[li.rowCode] = (row[li.rowCode] ?? money(0)).plus(li.amount);
    row.total = (row.total ?? money(0)).plus(r.totalAmount);
    byDay.set(key, row);
  }
  addSheet(wb, "1 Daily Scroll", `Daily Scroll Matrix ${month} / দৈনিক আদায় খতিয়ান`, [
    { header: "Date", key: "date", width: 12 },
    ...RECEIPT_CODE_LIST.map((c) => ({ header: `Code ${c}`, key: `c${c}`, money: true, width: 12 })),
    { header: "Total", key: "total", money: true },
  ], [...byDay.keys()].sort().map((k) => {
    const r = byDay.get(k)!;
    return { date: k.split("-").reverse().join("-"), ...Object.fromEntries(RECEIPT_CODE_LIST.map((c) => [`c${c}`, r[c] ? n(r[c]) : null])), total: n(r.total) };
  }));

  addSheet(wb, "2 Vouchers", `Payment Vouchers ${month} / প্রদান ভাউচার`, [
    { header: "Voucher No", key: "no", width: 12 }, { header: "Date", key: "date", width: 12 }, { header: "Type", key: "type", width: 22 }, { header: "Payee", key: "payee", width: 24 },
    { header: "Dr GL", key: "dr", width: 8 }, { header: "Cr GL", key: "cr", width: 8 }, { header: "Amount", key: "amt", money: true }, { header: "Status", key: "status", width: 10 }, { header: "Narration", key: "nar", width: 40 },
  ], vouchers.map((v) => ({ no: v.voucherNumber, date: d(v.voucherDate), type: v.voucherType, payee: v.payeeName, dr: v.debitGlCode, cr: v.creditGlCode, amt: n(v.amount), status: v.status, nar: v.narration })));

  addSheet(wb, "3 Trial Balance", `Trial Balance as of ${d(to)} / রেওয়ামিল — ${tb.balanced ? "BALANCED" : "NOT BALANCED"}`, [
    { header: "Code", key: "code", width: 8 }, { header: "GL Head", key: "en", width: 40 }, { header: "খাত", key: "bn", width: 36 }, { header: "Debit", key: "dr", money: true }, { header: "Credit", key: "cr", money: true },
  ], tb.rows.map((r) => ({ code: r.code, en: r.nameEn, bn: r.nameBn, dr: n(r.debit) || null, cr: n(r.credit) || null })));

  addSheet(wb, "4 Income & Exp", `Income & Expenditure ${d(from)} — ${d(to)} / আয়-ব্যয় হিসাব (net surplus ${ie.netSurplus})`, [
    { header: "Section", key: "sec", width: 12 }, { header: "Code", key: "code", width: 8 }, { header: "GL Head", key: "en", width: 40 }, { header: "খাত", key: "bn", width: 36 }, { header: "Amount", key: "amt", money: true },
  ], [
    ...ie.income.map((r) => ({ sec: "Income", code: r.code, en: r.nameEn, bn: r.nameBn, amt: n(r.amount) })),
    ...ie.expenditure.map((r) => ({ sec: "Expenditure", code: r.code, en: r.nameEn, bn: r.nameBn, amt: -n(r.amount) })),
  ]);

  addSheet(wb, "5 Balance Sheet", `Balance Sheet as of ${d(to)} / উদ্বৃত্তপত্র — ${bs.balanced ? "BALANCED" : "NOT BALANCED"}`, [
    { header: "Section", key: "sec", width: 12 }, { header: "Code", key: "code", width: 8 }, { header: "GL Head", key: "en", width: 40 }, { header: "খাত", key: "bn", width: 36 }, { header: "Amount", key: "amt", money: true },
  ], [
    ...bs.assets.map((r) => ({ sec: "Asset", code: r.code, en: r.nameEn, bn: r.nameBn, amt: n(r.amount) })),
    ...bs.liabilities.map((r) => ({ sec: "Liability", code: r.code, en: r.nameEn, bn: r.nameBn, amt: n(r.amount) })),
    ...bs.equity.map((r) => ({ sec: "Equity", code: r.code, en: r.nameEn, bn: r.nameBn, amt: n(r.amount) })),
    ...(bs.unclosedSurplus !== "0.00" ? [{ sec: "Equity", code: "", en: "Current-period surplus (not yet closed)", bn: "চলতি মেয়াদের উদ্বৃত্ত", amt: n(bs.unclosedSurplus) }] : []),
  ], false);
  return { wb, fileName: `CMCCUL-Monthly-Ledger-${month}.xlsx` };
}

/** Builds the requested workbook as an .xlsx buffer. */
export async function buildExport(kind: string, opts: { month?: string | null } = {}): Promise<{ fileName: string; buffer: Buffer }> {
  let built: { wb: ExcelJS.Workbook; fileName: string };
  switch (kind) {
    case "members": built = await membersWorkbook(); break;
    case "schemes": built = await schemesWorkbook(); break;
    case "loans": built = await loansWorkbook(); break;
    case "ledger": built = await ledgerWorkbook(opts.month ?? isoDate(businessToday()).slice(0, 7)); break;
    default: throw new HttpError(404, "UNKNOWN_EXPORT", `Unknown export "${kind}".`);
  }
  return { fileName: built.fileName, buffer: Buffer.from(await built.wb.xlsx.writeBuffer()) };
}
