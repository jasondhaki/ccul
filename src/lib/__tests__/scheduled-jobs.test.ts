import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { utcDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { normalizeMsisdn } from "@/lib/sms-gateway";
import { assessLateFees, detectDefaulters, getSystemActor, runJob, snapshotSavingsBalances, type JobActor } from "@/modules/jobs/service";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe("normalizeMsisdn", () => {
  it("accepts BD mobiles in local, 880 and +880 forms and rejects the rest", () => {
    expect(normalizeMsisdn("01711000000")).toBe("8801711000000");
    expect(normalizeMsisdn("8801711000000")).toBe("8801711000000");
    expect(normalizeMsisdn("+880 1711-000000")).toBe("8801711000000");
    expect(normalizeMsisdn("01211000000")).toBeNull();
    expect(normalizeMsisdn("0171100000")).toBeNull();
  });
});

// January 2020: the 10th was a Friday, so the grace window runs through Saturday the 11th.
const JAN11 = utcDate(2020, 1, 11);
const JAN12 = utcDate(2020, 1, 12);

describe.skipIf(!reachable)("scheduled jobs: snapshots, late fees, defaulters", () => {
  let actor: JobActor;
  const ids = { member: "", guarantor: "", loan: "", td: "", share: "", s1: "", s2: "" };
  const memberMobile = "01755" + tag.slice(-6).padStart(6, "0");
  const guarantorMobile = "01866" + tag.slice(-6).padStart(6, "0");
  let shareFine = money(0);

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    const s = await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null, smsNotificationsEnabled: true, emailNotificationsEnabled: true }, create: { id: "default" } });
    shareFine = money(s.defaultShareFineAmt);
    actor = await getSystemActor();
    const base = { fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1980-01-01"), churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", admissionDate: utcDate(2019, 1, 1) };
    const m = await prisma.member.create({
      data: {
        ...base, memberNumber: `J${tag}1`, fullNameEn: "Job Borrower", fullNameBn: "ঋণগ্রহীতা", mobileNumber: memberMobile, email: `j${tag}@example.com`,
        shareAccount: { create: { accountNumber: `SH-J${tag}1`, totalBalance: "1000.00" } },
        savingsAccounts: { create: [
          { accountNumber: `GS-J${tag}1`, currentBalance: "5000.00", openedDate: utcDate(2019, 12, 1) },
          { accountNumber: `GS-J${tag}2`, currentBalance: "800.00", openedDate: utcDate(2019, 6, 1) },
        ] },
      },
      include: { shareAccount: true, savingsAccounts: { orderBy: { accountNumber: "asc" } } },
    });
    const g = await prisma.member.create({ data: { ...base, memberNumber: `J${tag}2`, fullNameEn: "Job Guarantor", fullNameBn: "জামিনদার", mobileNumber: guarantorMobile } });
    Object.assign(ids, { member: m.id, guarantor: g.id, share: m.shareAccount!.id, s1: m.savingsAccounts[0]!.id, s2: m.savingsAccounts[1]!.id });

    // Loan: Oct–Jan installments unpaid (Jan half-paid on principal), Feb not yet due.
    const due = (y: number, mo: number, n: number, principalPaid = "0.00") => ({
      installmentNo: n, billingYear: y, billingMonth: mo, dueDate: utcDate(y, mo, 10), principalDue: "1000.00", interestDue: "100.00", totalDue: "1100.00", principalPaid,
    });
    const loan = await prisma.loanAccount.create({
      data: {
        memberId: m.id, accountNumber: `LN-J${tag}-01`, principalApproved: "5000.00", principalDisbursed: "5000.00", principalOutstanding: "4500.00", principalPaid: "500.00",
        interestRate: "12.00", totalExpectedInterest: "500.00", tenureMonths: 5, totalInstallments: 5, monthlyInstallmentAmt: "1100.00", lifecycleStatus: "ACTIVE",
        disbursementDate: utcDate(2019, 9, 15),
        repaymentSchedule: { create: [due(2019, 10, 1), due(2019, 11, 2), due(2019, 12, 3), due(2020, 1, 4, "500.00"), due(2020, 2, 5)] },
        guarantors: { create: [
          { guarantorName: "Job Borrower", guarantorPhone: memberMobile, guarantorMemberId: m.id, relationship: "SELF" },
          { guarantorName: "Job Guarantor", guarantorPhone: guarantorMobile, guarantorMemberId: g.id, relationship: "Guarantor" },
        ] },
      },
    });
    ids.loan = loan.id;

    // MSS: Dec and Jan unpaid → 2 missed (below the defaulter threshold).
    const td = await prisma.termDepositAccount.create({
      data: {
        memberId: m.id, accountNumber: `MSS-J${tag}-A`, schemeType: "MONTHLY_SAVINGS_SCHEME", tenureYears: 5, monthlyInstallment: "500.00", totalInstallments: 60,
        expectedMaturityAmount: "40000.00", startDate: utcDate(2019, 12, 1), maturityDate: utcDate(2024, 12, 1),
        installmentSchedule: { create: [
          { installmentNo: 1, billingYear: 2019, billingMonth: 12, dueDate: utcDate(2019, 12, 10), amountDue: "500.00" },
          { installmentNo: 2, billingYear: 2020, billingMonth: 1, dueDate: utcDate(2020, 1, 10), amountDue: "500.00" },
          { installmentNo: 3, billingYear: 2020, billingMonth: 2, dueDate: utcDate(2020, 2, 10), amountDue: "500.00" },
        ] },
      },
    });
    ids.td = td.id;

    await prisma.savingsDailyBalance.createMany({ data: [
      { savingsAccountId: ids.s1, balanceDate: utcDate(2019, 12, 20), closingBalance: "4000.00" },
      { savingsAccountId: ids.s1, balanceDate: utcDate(2020, 1, 5), closingBalance: "5000.00" },
    ] });
  });

  it("backfills missing daily savings snapshots by carrying the last balance forward, idempotently", async () => {
    const r = await snapshotSavingsBalances(utcDate(2020, 1, 7));
    expect(r.from).toBe("2020-01-01");
    const snaps = async (id: string) =>
      (await prisma.savingsDailyBalance.findMany({ where: { savingsAccountId: id, balanceDate: { gte: utcDate(2020, 1, 1) } }, orderBy: { balanceDate: "asc" } }))
        .map((s) => `${s.balanceDate.getUTCDate()}:${money(s.closingBalance).toFixed(0)}`);
    expect(await snaps(ids.s1)).toEqual(["1:4000", "2:4000", "3:4000", "4:4000", "5:5000", "6:5000", "7:5000"]);
    expect(await snaps(ids.s2)).toEqual(["1:800", "2:800", "3:800", "4:800", "5:800", "6:800", "7:800"]);
    await snapshotSavingsBalances(utcDate(2020, 1, 7));
    expect(await snaps(ids.s1)).toHaveLength(7);
  });

  it("does nothing while the holiday-shifted grace window is open (10th was a Friday)", async () => {
    expect(await assessLateFees(actor, JAN11)).toMatchObject({ skipped: "GRACE_PERIOD", graceEnd: "2020-01-11" });
    expect(await detectDefaulters(actor, JAN11)).toMatchObject({ skipped: "GRACE_PERIOD" });
  });

  it("assesses codes 06 / 09 / 05 once per account-month as memo fines with no journal entry", async () => {
    const res = await assessLateFees(actor, JAN12);
    expect(res).toMatchObject({ graceEnd: "2020-01-11" });

    const loan = await prisma.loanAccount.findUniqueOrThrow({ where: { id: ids.loan }, include: { repaymentSchedule: { orderBy: { installmentNo: "asc" } } } });
    expect(loan.repaymentSchedule[3]!.fineAssessed.toFixed(2)).toBe("12.00"); // (1100 − 500) × 2%
    expect(loan.repaymentSchedule[3]!.status).toBe("OVERDUE");
    expect(loan.repaymentSchedule[0]!.fineAssessed.toFixed(2)).toBe("0.00"); // only the current billing month is fined
    expect(loan.unpaidLoanFine.toFixed(2)).toBe("12.00");
    expect(loan.consecutiveMissedCount).toBe(4);
    expect(loan.lifecycleStatus).toBe("OVERDUE");

    const td = await prisma.termDepositAccount.findUniqueOrThrow({ where: { id: ids.td }, include: { installmentSchedule: { orderBy: { installmentNo: "asc" } } } });
    expect(td.installmentSchedule[1]!.fineAssessed.toFixed(2)).toBe("10.00"); // 500 × 2 / 100
    expect(td.unpaidLateFine.toFixed(2)).toBe("10.00");
    expect(td.consecutiveMissedCount).toBe(2);

    const share = await prisma.shareAccount.findUniqueOrThrow({ where: { id: ids.share } });
    expect(share.unpaidShareFine.toFixed(2)).toBe(shareFine.toFixed(2));

    const ledger = await prisma.subLedgerTransaction.findMany({ where: { memberId: ids.member, voucherNo: "PEN-202001" }, orderBy: { rowCode: "asc" } });
    expect(ledger.map((l) => [l.rowCode, l.transactionType, l.debitAmount.toFixed(2), l.journalEntryId])).toEqual([
      ["05", "SHARE_FINE_ASSESSED", shareFine.toFixed(2), null],
      ["06", "LOAN_FINE_ASSESSED", "12.00", null],
      ["09", "SAVINGS_FINE_ASSESSED", "10.00", null],
    ]);
    expect(await prisma.penaltyAssessmentLog.count({ where: { accountId: { in: [ids.loan, ids.td, ids.share] }, billingYear: 2020, billingMonth: 1 } })).toBe(3);

    // Re-run (e.g. the daily 00:05 trigger on the 13th): nothing is fined twice.
    await assessLateFees(actor, utcDate(2020, 1, 13));
    expect((await prisma.loanAccount.findUniqueOrThrow({ where: { id: ids.loan } })).unpaidLoanFine.toFixed(2)).toBe("12.00");
    expect((await prisma.termDepositAccount.findUniqueOrThrow({ where: { id: ids.td } })).unpaidLateFine.toFixed(2)).toBe("10.00");
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: ids.share } })).unpaidShareFine.toFixed(2)).toBe(shareFine.toFixed(2));
    expect(await prisma.subLedgerTransaction.count({ where: { memberId: ids.member, voucherNo: "PEN-202001" } })).toBe(3);
  });

  it("flags defaulters, alerts the member and (at 4 months) real guarantors once per month", async () => {
    const res = await detectDefaulters(actor, JAN12);
    if ("skipped" in res) throw new Error("defaulter job should run after the grace day");
    expect(res.accounts).toContain(`LN-J${tag}-01`);
    expect(res.accounts).not.toContain(`MSS-J${tag}-A`);

    const loan = await prisma.loanAccount.findUniqueOrThrow({ where: { id: ids.loan } });
    expect([loan.lifecycleStatus, loan.status]).toEqual(["DEFAULTER", "DEFAULTER"]);
    expect((await prisma.termDepositAccount.findUniqueOrThrow({ where: { id: ids.td } })).status).toBe("ACTIVE");

    const logs = async () => prisma.notificationLog.findMany({ where: { messageBody: { contains: `LN-J${tag}-01` } }, select: { channel: true, triggerReason: true, recipientAddress: true, deliveryStatus: true, messageBody: true } });
    const first = await logs();
    const member = first.filter((l) => l.triggerReason === "DEFAULTER_3_MONTHS");
    expect(member.map((l) => l.channel).sort()).toEqual(["EMAIL", "SMS"]);
    expect(member.find((l) => l.channel === "SMS")).toMatchObject({ recipientAddress: memberMobile, deliveryStatus: "SENT" });
    expect(member.find((l) => l.channel === "SMS")!.messageBody).toContain("৳3912.00"); // 4 × 1100 − 500 paid + 12 fine
    const guarantor = first.filter((l) => l.triggerReason === "GUARANTOR_4_MONTHS");
    expect(guarantor.map((l) => l.recipientAddress)).toEqual([guarantorMobile]); // the borrower's own SELF pledge is not alerted

    await detectDefaulters(actor, utcDate(2020, 1, 13));
    expect(await logs()).toHaveLength(first.length);
  });

  it("runJob times the run and records a JOB_RUN audit row", async () => {
    const r = await runJob("BIANNUAL_INTEREST_DRAFT", { trigger: "MANUAL", asOf: JAN12 });
    expect(r).toMatchObject({ ok: true, job: "BIANNUAL_INTEREST_DRAFT", asOf: "2020-01-12", summary: { year: 2020, period: "JAN_JUN" } });
    const audit = await prisma.auditLog.findFirst({ where: { action: "JOB_RUN", entityId: "BIANNUAL_INTEREST_DRAFT" }, orderBy: { createdAt: "desc" } });
    expect(audit?.userId).toBe("system-scheduler");
  });
});
