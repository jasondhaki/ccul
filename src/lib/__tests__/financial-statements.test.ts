import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { utcDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import {
  buildPlan, closeFinancialYear, getBalanceSheet, getIncomeExpenditure, getLedgerBook, getReceiptsAndPayments, getTrialBalance, previewYearEndClose,
} from "@/modules/accounting/statements";
import { beginPosting, postJournalEntryInsideTx } from "@/modules/ledger/service";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);
const d = (a: string, b: string) => money(a).minus(money(b)).toFixed(2);
const amt = (rows: { code: string; amount: string }[], code: string) => rows.find((r) => r.code === code)?.amount ?? "0.00";

describe("year-end surplus allocation plan", () => {
  const settings = { statutoryReservePercent: "15.00", coopDevFundPercent: "3.00", closedThroughDate: null };
  const t = (debit: string, credit: string) => ({ debit: money(debit), credit: money(credit) });

  it("splits a surplus 15% / 3% / remainder and zeroes every revenue and expense head", () => {
    const p = buildPlan(new Map([["4010", t("0", "10000.33")], ["5040", t("2500.00", "0")], ["1010", t("7500.33", "0")]]), utcDate(2026, 6, 30), settings);
    expect(p).toMatchObject({ netSurplus: "7500.33", statutoryReserve: "1125.05", coopDevFund: "225.01", retainedEarnings: "6150.27", trialBalanced: true });
    expect(p.lines).toEqual([
      { glAccountCode: "4010", debit: "10000.33", credit: "0.00" },
      { glAccountCode: "5040", debit: "0.00", credit: "2500.00" },
      { glAccountCode: "3010", debit: "0.00", credit: "1125.05" },
      { glAccountCode: "2080", debit: "0.00", credit: "225.01" },
      { glAccountCode: "3020", debit: "0.00", credit: "6150.27" },
    ]);
    const dr = p.lines.reduce((s, l) => s.plus(l.debit), money(0));
    const cr = p.lines.reduce((s, l) => s.plus(l.credit), money(0));
    expect(dr.eq(cr)).toBe(true);
  });

  it("puts a deficit wholly against retained earnings with no statutory reserve", () => {
    const p = buildPlan(new Map([["4010", t("0", "1000.00")], ["5040", t("1600.00", "0")]]), utcDate(2026, 6, 30), settings);
    expect(p).toMatchObject({ netSurplus: "-600.00", statutoryReserve: "0.00", coopDevFund: "0.00", retainedEarnings: "-600.00", trialBalanced: false });
    expect(p.lines.at(-1)).toEqual({ glAccountCode: "3020", debit: "600.00", credit: "0.00" });
  });
});

// Fiscal year 1999: far from every other suite's dates; assertions are before/after deltas so reruns stay green.
const FROM = utcDate(1999, 1, 1);
const TO = utcDate(1999, 12, 31);

const snapshot = async () => ({
  cash: await getLedgerBook("CASH", FROM, TO),
  bank: await getLedgerBook("BANK", FROM, TO),
  rp: await getReceiptsAndPayments(FROM, TO),
  ie: await getIncomeExpenditure(FROM, TO),
  tb: await getTrialBalance(TO),
  bs: await getBalanceSheet(TO),
  plan: await previewYearEndClose(TO),
});

describe.skipIf(!reachable)("financial statements & year-end close (DB)", () => {
  let admin: SessionUser;
  let before: Awaited<ReturnType<typeof snapshot>>;
  let after: Awaited<ReturnType<typeof snapshot>>;

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null }, create: { id: "default" } });
    const u = await prisma.user.create({
      data: { username: `yec_${tag}`, passwordHash: await bcrypt.hash("pw", 4), pinHash: await bcrypt.hash("135790", 4), fullNameEn: "YEC Admin", role: "SUPER_ADMIN" },
    });
    admin = { id: u.id, username: u.username, fullNameEn: u.fullNameEn, fullNameBn: null, role: "SUPER_ADMIN", status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };

    before = await snapshot();
    const post = (date: Date, narration: string, lines: { glAccountCode: string; debit?: string; credit?: string }[]) =>
      prisma.$transaction(async (tx) => {
        await beginPosting(tx, date);
        return postJournalEntryInsideTx(tx, { entryDate: date, referenceType: "MANUAL_JV", narration, createdById: admin.id, lines });
      });
    await post(utcDate(1999, 3, 10), "Receipt", [{ glAccountCode: "1010", debit: "10000.00" }, { glAccountCode: "2010", credit: "6000.00" }, { glAccountCode: "4010", credit: "4000.00" }]);
    await post(utcDate(1999, 4, 5), "Salary", [{ glAccountCode: "5040", debit: "1000.00" }, { glAccountCode: "1010", credit: "1000.00" }]);
    await post(utcDate(1999, 5, 1), "Cash to bank", [{ glAccountCode: "1020", debit: "2000.00" }, { glAccountCode: "1010", credit: "2000.00" }]);
    after = await snapshot();
  });

  afterAll(async () => {
    await prisma.systemSetting.update({ where: { id: "default" }, data: { closedThroughDate: null } });
  });

  it("runs the cash book and bank ledger with running balances", () => {
    expect(d(after.cash.totalDebit, before.cash.totalDebit)).toBe("10000.00");
    expect(d(after.cash.totalCredit, before.cash.totalCredit)).toBe("3000.00");
    expect(d(after.cash.closingBalance, before.cash.closingBalance)).toBe("7000.00");
    expect(after.cash.rows.at(-1)!.balance).toBe(after.cash.closingBalance);
    expect(d(after.bank.closingBalance, before.bank.closingBalance)).toBe("2000.00");
  });

  it("builds a receipt & payment account that ties to the ledger and nets out contra", () => {
    expect(d(amt(after.rp.receipts, "2010"), amt(before.rp.receipts, "2010"))).toBe("6000.00");
    expect(d(amt(after.rp.receipts, "4010"), amt(before.rp.receipts, "4010"))).toBe("4000.00");
    expect(d(amt(after.rp.payments, "5040"), amt(before.rp.payments, "5040"))).toBe("1000.00");
    expect(after.rp.receipts.some((r) => r.code === "1010" || r.code === "1020")).toBe(false);
    expect(after.rp.balanced).toBe(true);
  });

  it("reports income, expenditure and net surplus", () => {
    expect(d(after.ie.totalIncome, before.ie.totalIncome)).toBe("4000.00");
    expect(d(after.ie.totalExpenditure, before.ie.totalExpenditure)).toBe("1000.00");
    expect(d(after.ie.netSurplus, before.ie.netSurplus)).toBe("3000.00");
  });

  it("keeps the trial balance and balance sheet in agreement", () => {
    expect(after.tb.balanced).toBe(true);
    expect(after.tb.totalDebit).toBe(after.tb.totalCredit);
    expect(after.bs.balanced).toBe(true);
    expect(after.bs.totalAssets).toBe(after.bs.totalLiabilitiesAndEquity);
  });

  it("closes the year: allocates the surplus, locks the period, and refuses a second close", async () => {
    expect(d(after.plan.netSurplus, before.plan.netSurplus)).toBe("3000.00");
    const reserveBefore = await prisma.glAccount.findUniqueOrThrow({ where: { code: "3010" } });
    await expect(closeFinancialYear(admin, { closingDate: "1999-12-31", pin: "000000" })).rejects.toMatchObject({ statusCode: 401 });
    const res = await closeFinancialYear(admin, { closingDate: "1999-12-31", pin: "135790" });
    expect(res.netSurplus).toBe(after.plan.netSurplus);
    expect(money(res.statutoryReserve).eq(money(res.netSurplus).times("0.15").toDecimalPlaces(2))).toBe(true);
    expect(money(res.statutoryReserve).plus(res.coopDevFund).plus(res.retainedEarnings).toFixed(2)).toBe(res.netSurplus);

    const settings = await prisma.systemSetting.findUniqueOrThrow({ where: { id: "default" } });
    expect(settings.closedThroughDate?.toISOString().slice(0, 10)).toBe("1999-12-31");
    const reserveAfter = await prisma.glAccount.findUniqueOrThrow({ where: { code: "3010" } });
    expect(d(reserveAfter.currentBalance.toString(), reserveBefore.currentBalance.toString())).toBe(res.statutoryReserve);

    const bs = await getBalanceSheet(TO);
    expect(bs.unclosedSurplus).toBe("0.00");
    expect(bs.balanced).toBe(true);
    expect((await getIncomeExpenditure(FROM, TO)).netSurplus).toBe(after.ie.netSurplus); // closing entry excluded
    expect(await prisma.auditLog.count({ where: { userId: admin.id, action: "YEAR_END_CLOSED" } })).toBe(1);

    await expect(closeFinancialYear(admin, { closingDate: "1999-12-31", pin: "135790" })).rejects.toMatchObject({ statusCode: 422 });
    await expect(previewYearEndClose(utcDate(1999, 6, 30))).rejects.toMatchObject({ code: "PERIOD_ALREADY_CLOSED" });
  });
});
