import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { addDays, businessToday, isoDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { getDailyScroll } from "@/modules/collections/queries";
import { createReceipt, createReceiptSchema } from "@/modules/collections/service";
import { createVoucher, createVoucherSchema, getVoucherMemberContext, type CreateVoucherInput } from "@/modules/vouchers/service";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe.skipIf(!reachable)("payment vouchers & daily scroll", () => {
  const today = businessToday();
  let accountant: SessionUser;
  const ids = { member: "", share: "", savings: "", term: "", fdr: "" };
  const gl = async (code: string) => money((await prisma.glAccount.findUniqueOrThrow({ where: { code } })).currentBalance);
  const voucher = (v: Partial<CreateVoucherInput> & Pick<CreateVoucherInput, "voucherType" | "amount">) =>
    createVoucherSchema.parse({ idempotencyKey: randomUUID(), voucherDate: isoDate(today), memberId: ids.member, narration: "Test voucher", signatureVerified: true, ...v });

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null }, create: { id: "default" } });
    const u = await prisma.user.create({ data: { username: `a_v${tag}`, passwordHash: "x", fullNameEn: "Acc", role: "ACCOUNTANT" } });
    accountant = { id: u.id, username: u.username, fullNameEn: "Acc", fullNameBn: null, role: "ACCOUNTANT", status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };
    const m = await prisma.member.create({
      data: {
        memberNumber: `V${tag}`, fullNameEn: "Voucher Member", fullNameBn: "সদস্য", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1980-01-01"),
        churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01711000000",
        shareAccount: { create: { accountNumber: `SH-V${tag}`, totalBalance: "3000.00", totalShares: 30, lienLockedAmount: "500.00" } },
        savingsAccounts: { create: { accountNumber: `GS-V${tag}`, currentBalance: "1000.00", lienLockedAmount: "200.00", unpaidDepositFine: "30.00" } },
        termDeposits: {
          create: {
            accountNumber: `MSS-V${tag}-A`, schemeType: "MONTHLY_SAVINGS_SCHEME", tenureYears: 5, monthlyInstallment: "1000.00", totalInstallments: 60, paidInstallmentsCount: 12,
            principalDeposited: "12000.00", unpaidLateFine: "50.00", expectedMaturityAmount: "70000.00", startDate: addDays(today, -400), maturityDate: addDays(today, 1400),
          },
        },
        fdrAccounts: { create: { accountNumber: `FDR-V${tag}-01`, principalAmount: "50000.00", tenureMonths: 12, interestRate: "9.00", maturityAmount: "54500.00", startDate: addDays(today, -370), maturityDate: addDays(today, -5) } },
      },
      include: { shareAccount: true, savingsAccounts: true, termDeposits: true, fdrAccounts: true },
    });
    Object.assign(ids, { member: m.id, share: m.shareAccount!.id, savings: m.savingsAccounts[0]!.id, term: m.termDeposits[0]!.id, fdr: m.fdrAccounts[0]!.id });
    // Fund the FDR through a real receipt so encashment sees a posted deposit.
    await createReceipt(accountant, createReceiptSchema.parse({
      idempotencyKey: randomUUID(), memberId: m.id, receiptDate: isoDate(today), paymentMode: "BANK_TRANSFER", bankOrMfsReference: "BT1",
      lineItems: [{ rowCode: "11", subTypeKey: "FDR_DEPOSIT", targetSubAccountId: ids.fdr, amount: "50000" }], expectedTotalAmount: "50000",
    }));
  });

  it("requires specimen-signature verification for member payouts", () => {
    expect(() => voucher({ voucherType: "SAVINGS_WITHDRAWAL", targetAccountId: "x", amount: "10", signatureVerified: false })).toThrow(/signatureNotVerified/);
  });

  it("caps savings withdrawals at balance − lien − fine − 20 and lowers today's daily balance", async () => {
    await expect(createVoucher(accountant, voucher({ voucherType: "SAVINGS_WITHDRAWAL", targetAccountId: ids.savings, amount: "750.01" }))).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE" });
    const cash = await gl("1010");
    const { voucher: v } = await createVoucher(accountant, voucher({ voucherType: "SAVINGS_WITHDRAWAL", targetAccountId: ids.savings, amount: "750" }));
    expect(v.voucherNumber).toMatch(/^PV-\d+$/);
    expect((await prisma.savingsAccount.findUniqueOrThrow({ where: { id: ids.savings } })).currentBalance.toString()).toBe("250");
    const snap = await prisma.savingsDailyBalance.findUniqueOrThrow({ where: { savingsAccountId_balanceDate: { savingsAccountId: ids.savings, balanceDate: today } } });
    expect(snap.closingBalance.toString()).toBe("250"); // no earlier snapshot: seeded from the real balance
    expect((await gl("1010")).minus(cash).toString()).toBe("-750");
  });

  it("blocks share refunds while lien-locked", async () => {
    await expect(createVoucher(accountant, voucher({ voucherType: "SHARE_REFUND", targetAccountId: ids.share, amount: "100" }))).rejects.toMatchObject({ code: "LIEN_LOCKED" });
  });

  it("pays a premature MSS encashment at the general savings rate, deducts the fine and closes the account", async () => {
    const ctx = await getVoucherMemberContext(accountant, `V${tag}`);
    const t = ctx.terms.find((x) => x.id === ids.term)!;
    // k = 12: I = 1000 × 6%/12 × 12×13/2 = 390.00; payout = 12000 + 390 − 50
    expect(t).toMatchObject({ interest: "390.00", fine: "50.00", payout: "12340.00", rule: "GENERAL_SAVINGS_RATE", blocked: null });
    await expect(createVoucher(accountant, voucher({ voucherType: "TERM_MATURITY_PAYOUT", targetAccountId: ids.term, amount: "12000" }))).rejects.toMatchObject({ code: "AMOUNT_MISMATCH" });
    const exp = await gl("5020");
    const { voucher: v } = await createVoucher(accountant, voucher({ voucherType: "TERM_MATURITY_PAYOUT", targetAccountId: ids.term, amount: t.payout }));
    const je = await prisma.journalEntry.findUniqueOrThrow({ where: { id: v.journalEntryId! }, include: { lines: true } });
    expect(je.totalDebit.toString()).toBe("12390");
    expect((await gl("5020")).minus(exp).toString()).toBe("390");
    expect((await prisma.termDepositAccount.findUniqueOrThrow({ where: { id: ids.term } })).status).toBe("CLOSED");
  });

  it("encashes a matured FDR with full contract interest", async () => {
    const ctx = await getVoucherMemberContext(accountant, `V${tag}`);
    const f = ctx.fdrs.find((x) => x.id === ids.fdr)!;
    expect(f).toMatchObject({ interest: "4500.00", payout: "54500.00", rule: "MATURED" });
    await createVoucher(accountant, voucher({ voucherType: "FDR_ENCASHMENT", targetAccountId: ids.fdr, amount: f.payout, paymentMode: "BANK_TRANSFER", chequeOrRefNo: "CHQ1" }));
    const fdr = await prisma.fdrAccount.findUniqueOrThrow({ where: { id: ids.fdr } });
    expect(fdr.status).toBe("CLOSED");
    expect(fdr.interestPaidOut.toString()).toBe("4500");
  });

  it("posts office expenses and bank contra entries", async () => {
    const [cash, bank, rent] = [await gl("1010"), await gl("1020"), await gl("5050")];
    await createVoucher(accountant, voucher({ voucherType: "OFFICE_EXPENSE", memberId: undefined, signatureVerified: undefined, expenseGlCode: "5050", payeeName: "Landlord", amount: "1200" }));
    await createVoucher(accountant, voucher({ voucherType: "BANK_CONTRA", memberId: undefined, signatureVerified: undefined, contraDirection: "CASH_TO_BANK", amount: "300" }));
    expect((await gl("5050")).minus(rent).toString()).toBe("1200");
    expect((await gl("1010")).minus(cash).toString()).toBe("-1500");
    expect((await gl("1020")).minus(bank).toString()).toBe("300");
  });

  it("builds the daily scroll with per-code totals", async () => {
    const scroll = await getDailyScroll(accountant, today);
    const mine = scroll.rows.find((r) => r.memberNumber === `V${tag}`)!;
    expect(mine.byCode["11"]).toBe("50000.00");
    expect(money(scroll.totals["11"]).gte(50000)).toBe(true);
    expect(money(scroll.grandTotal).gte(money(scroll.cashTotal))).toBe(true);
  });
});
