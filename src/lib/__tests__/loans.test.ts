import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { addDays, businessToday, isoDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { createReceipt, createReceiptSchema } from "@/modules/collections/service";
import { applyForLoan, applyLoanSchema, decideLoan, disburseLoan, disburseSchema, lppfClaim, lppfClaimSchema } from "@/modules/loans/service";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe.skipIf(!reachable)("loan application, disbursement, settlement and LPPF write-off", () => {
  const today = businessToday();
  let accountant: SessionUser;
  let manager: SessionUser;
  const m = { borrower: "", g1: "", g2: "", bShare: "", bSavings: "", g1Share: "", g2Savings: "", mss: "" };
  const gl = async (code: string) => money((await prisma.glAccount.findUniqueOrThrow({ where: { code } })).currentBalance);
  const session = (u: { id: string; username: string }, role: SessionUser["role"]): SessionUser => ({ id: u.id, username: u.username, fullNameEn: role, fullNameBn: null, role, status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 });

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null }, create: { id: "default" } });
    accountant = session(await prisma.user.create({ data: { username: `acc_l${tag}`, passwordHash: "x", fullNameEn: "A", role: "ACCOUNTANT" } }), "ACCOUNTANT");
    manager = session(await prisma.user.create({ data: { username: `mgr_l${tag}`, passwordHash: "x", pinHash: bcrypt.hashSync("246810", 4), fullNameEn: "M", role: "MANAGER" } }), "MANAGER");
    const mk = async (n: string, share: string, savings: string) => {
      const r = await prisma.member.create({
        data: {
          memberNumber: n, fullNameEn: `Member ${n}`, fullNameBn: "সদস্য", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1980-01-01"),
          churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01711000000",
          shareAccount: { create: { accountNumber: `SH-${n}`, totalBalance: share } },
          savingsAccounts: { create: { accountNumber: `GS-${n}`, currentBalance: savings } },
        },
        include: { shareAccount: true, savingsAccounts: true },
      });
      return r;
    };
    const b = await mk(`L${tag}1`, "6000.00", "4000.00");
    const g1 = await mk(`L${tag}2`, "30000.00", "1000.00");
    const g2 = await mk(`L${tag}3`, "500.00", "20000.00");
    Object.assign(m, { borrower: b.id, g1: g1.id, g2: g2.id, bShare: b.shareAccount!.id, bSavings: b.savingsAccounts[0]!.id, g1Share: g1.shareAccount!.id, g2Savings: g2.savingsAccounts[0]!.id });
    const mss = await prisma.termDepositAccount.create({
      data: { memberId: b.id, accountNumber: `MSS-L${tag}-A`, schemeType: "MONTHLY_SAVINGS_SCHEME", tenureYears: 5, monthlyInstallment: "1000.00", totalInstallments: 60, paidInstallmentsCount: 30, principalDeposited: "30000.00", expectedMaturityAmount: "70000.00", startDate: addDays(today, -900), maturityDate: addDays(today, 900) },
    });
    m.mss = mss.id;
  });

  const general = (over: Record<string, unknown> = {}) =>
    applyLoanSchema.parse({
      memberId: m.borrower, loanType: "GENERAL_LOAN", principal: "50000", interestRate: "12", interestMethod: "REDUCING_BALANCE", tenureMonths: 12, purpose: "Shop stock",
      ownPledgeShare: "5000", ownPledgeSavings: "3000",
      guarantors: [{ memberId: m.g1, pledgedShare: "25000" }, { memberId: m.g2, pledgedSavings: "17000" }],
      ...over,
    });

  it("rejects applications that break share-ratio, coverage or capacity rules", async () => {
    await expect(applyForLoan(accountant, general({ principal: "70000" }))).rejects.toMatchObject({ code: "SHARE_RATIO" });
    await expect(applyForLoan(accountant, general({ guarantors: [{ memberId: m.g1, pledgedShare: "25000" }] }))).rejects.toMatchObject({ code: "COVERAGE_SHORT" });
    await expect(applyForLoan(accountant, general({ guarantors: [{ memberId: m.g1, pledgedShare: "40000" }, { memberId: m.g2, pledgedSavings: "17000" }] }))).rejects.toMatchObject({ code: "PLEDGE_EXCEEDS_AVAILABLE" });
    await expect(applyForLoan(accountant, applyLoanSchema.parse({ memberId: m.borrower, loanType: "MSS_BACKED_LOAN", principal: "10000", interestRate: "10", tenureMonths: 12, purpose: "School fees", backedByTermDepositId: m.mss }))).rejects.toMatchObject({ code: "MSS_NOT_ELIGIBLE" });
  });

  let loanId = "";
  it("applies, approves and disburses: liens lock, schedule and voucher post, LPPF is deducted", async () => {
    const applied = await applyForLoan(accountant, general());
    loanId = applied.id;
    expect(applied.accountNumber).toBe(`LN-L${tag}1-01`);
    await expect(disburseLoan(manager, loanId, disburseSchema.parse({ disbursementDate: isoDate(today), idempotencyKey: randomUUID() }))).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await decideLoan(manager, loanId, { approve: true });

    const [cash, recv, lppf] = [await gl("1010"), await gl("1040"), await gl("2050")];
    const key = randomUUID();
    const res = await disburseLoan(manager, loanId, disburseSchema.parse({ disbursementDate: isoDate(today), idempotencyKey: key, loanFormFee: "100" }));
    expect(res.net).toBe("49400.00"); // 50000 − 1% LPPF (500) − form fee (100)
    expect((await disburseLoan(manager, loanId, disburseSchema.parse({ disbursementDate: isoDate(today), idempotencyKey: key }))).replay).toBe(true);
    expect((await gl("1010")).minus(cash).toString()).toBe("-49400");
    expect((await gl("1040")).minus(recv).toString()).toBe("50000");
    expect((await gl("2050")).minus(lppf).toString()).toBe("500");

    const loan = await prisma.loanAccount.findUniqueOrThrow({ where: { id: loanId }, include: { repaymentSchedule: true, guarantors: true } });
    expect(loan.lifecycleStatus).toBe("ACTIVE");
    expect(loan.repaymentSchedule).toHaveLength(12);
    expect(loan.repaymentSchedule.reduce((s, r) => s.plus(money(r.principalDue)), money(0)).toString()).toBe("50000");
    expect(loan.guarantors.every((g) => g.isLienActive)).toBe(true);
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: m.g1Share } })).lienLockedAmount.toString()).toBe("25000");
    expect((await prisma.savingsAccount.findUniqueOrThrow({ where: { id: m.g2Savings } })).lienLockedAmount.toString()).toBe("17000");
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: m.bShare } })).lienLockedAmount.toString()).toBe("5000");
    expect((await prisma.savingsAccount.findUniqueOrThrow({ where: { id: m.bSavings } })).lienLockedAmount.toString()).toBe("3000");
  });

  it("releases every lien when the loan is paid off on a receipt", async () => {
    const loan = await prisma.loanAccount.findUniqueOrThrow({ where: { id: loanId }, include: { repaymentSchedule: true } });
    const interest = loan.repaymentSchedule.reduce((s, r) => s.plus(money(r.interestDue)), money(0)).toFixed(2);
    await createReceipt(accountant, createReceiptSchema.parse({
      idempotencyKey: randomUUID(), memberId: m.borrower, receiptDate: isoDate(today), paymentMode: "CASH",
      lineItems: [{ rowCode: "03", subTypeKey: "LOAN_INTEREST", targetSubAccountId: loanId, amount: interest }, { rowCode: "02", subTypeKey: "LOAN_PRINCIPAL", targetSubAccountId: loanId, amount: "50000" }],
      expectedTotalAmount: money(interest).plus(50000).toFixed(2),
    }));
    const after = await prisma.loanAccount.findUniqueOrThrow({ where: { id: loanId } });
    expect(after.lifecycleStatus).toBe("SETTLED");
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: m.g1Share } })).lienLockedAmount.toString()).toBe("0");
    expect((await prisma.savingsAccount.findUniqueOrThrow({ where: { id: m.bSavings } })).lienLockedAmount.toString()).toBe("0");
  });

  it("writes an emergency loan off against LPPF for a deceased borrower (PIN-gated)", async () => {
    const { id } = await applyForLoan(accountant, applyLoanSchema.parse({ memberId: m.g1, loanType: "EMERGENCY_LOAN", principal: "10000", interestRate: "12", tenureMonths: 6, purpose: "Medical" }));
    await decideLoan(manager, id, { approve: true });
    await disburseLoan(manager, id, disburseSchema.parse({ disbursementDate: isoDate(today), idempotencyKey: randomUUID() }));
    // Fund the LPPF reserve through a real code-04 collection so the claim is covered.
    await createReceipt(accountant, createReceiptSchema.parse({
      idempotencyKey: randomUUID(), memberId: m.g1, receiptDate: isoDate(today), paymentMode: "CASH",
      lineItems: [{ rowCode: "04", subTypeKey: "LPPF_CONTRIBUTION", targetSubAccountId: id, amount: "10000" }], expectedTotalAmount: "10000",
    }));
    const claim = (pin: string) => lppfClaim(manager, id, lppfClaimSchema.parse({ reason: "DEATH", narration: "Borrower passed away", pin, idempotencyKey: randomUUID() }));
    await expect(claim("246810")).rejects.toMatchObject({ code: "MEMBER_NOT_DECEASED" });
    await prisma.member.update({ where: { id: m.g1 }, data: { status: "DECEASED" } });
    await expect(claim("000000")).rejects.toMatchObject({ statusCode: 401 });
    const [reserve, recv] = [await gl("2050"), await gl("1040")];
    const r = await claim("246810");
    expect(r.writtenOff).toBe("10000.00");
    expect((await gl("2050")).minus(reserve).toString()).toBe("-10000");
    expect((await gl("1040")).minus(recv).toString()).toBe("-10000");
    const loan = await prisma.loanAccount.findUniqueOrThrow({ where: { id }, include: { repaymentSchedule: true } });
    expect(loan.lifecycleStatus).toBe("SETTLED");
    expect(loan.repaymentSchedule.every((s) => s.status === "WAIVED")).toBe(true);
  });
});
