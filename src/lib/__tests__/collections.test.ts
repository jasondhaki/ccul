import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { normalizeBengaliDigits } from "@/lib/formatters";
import { addDays, businessToday, isoDate } from "@/lib/interest-calculator";
import { Decimal, money } from "@/lib/money";
import { correctReceipt, createReceipt, createReceiptSchema, reverseReceipt, type CreateReceiptInput } from "@/modules/collections/service";
import { allocateWaterfall } from "@/modules/collections/waterfall";
import { getTerminalContext } from "@/modules/collections/queries";
import { postJournalEntryInsideTx } from "@/modules/ledger/service";
import type { SessionUser } from "@/types/auth";

describe("waterfall allocator", () => {
  const slots = (...p: [string, string][]) => p.map(([due, paid]) => ({ due: money(due), paid: money(paid) }));
  it("fills oldest rows first and reports the remainder", () => {
    const r = allocateWaterfall(slots(["500", "200"], ["500", "0"], ["500", "0"]), money("900"));
    expect(r.deltas.map(String)).toEqual(["300", "500", "100"]);
    expect(r.remainder.isZero()).toBe(true);
    expect(allocateWaterfall(slots(["500", "0"]), money("600")).remainder.toString()).toBe("100");
  });
  it("reverses by emptying the newest paid rows first", () => {
    const r = allocateWaterfall(slots(["500", "500"], ["500", "500"], ["500", "100"]), money("-300"));
    expect(r.deltas.map(String)).toEqual(["0", "-200", "-100"]);
  });
});

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe.skipIf(!reachable)("15-code receipt engine & reversal", () => {
  const today = businessToday();
  const date = isoDate(today);
  let teller: SessionUser;
  let manager: SessionUser;
  const m = { member: "", guarantor: "", share: "", savings: "", gShare: "", term: "", loan: "", fdr: "" };

  const session = (u: { id: string; username: string; role: SessionUser["role"] }): SessionUser => ({
    id: u.id, username: u.username, fullNameEn: u.username, fullNameBn: null, role: u.role, status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1,
  });
  const gl = async (code: string) => money((await prisma.glAccount.findUniqueOrThrow({ where: { code } })).currentBalance);
  const receipt = (lines: CreateReceiptInput["lineItems"], extra: Partial<CreateReceiptInput> = {}): CreateReceiptInput => createReceiptSchema.parse({
    idempotencyKey: randomUUID(), memberId: m.member, receiptDate: date, paymentMode: "CASH", lineItems: lines,
    expectedTotalAmount: lines.reduce((s, l) => s.plus(normalizeBengaliDigits(l.amount)), new Decimal(0)).toFixed(2), ...extra,
  });

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null }, create: { id: "default" } });
    const t = await prisma.user.create({ data: { username: `t_c${tag}`, passwordHash: "x", fullNameEn: "T", role: "TELLER" } });
    const mg = await prisma.user.create({ data: { username: `m_c${tag}`, passwordHash: "x", pinHash: bcrypt.hashSync("246810", 4), fullNameEn: "M", role: "MANAGER" } });
    teller = session({ ...t, role: "TELLER" });
    manager = session({ ...mg, role: "MANAGER" });

    const mk = (n: string) =>
      prisma.member.create({
        data: {
          memberNumber: n, fullNameEn: `Member ${n}`, fullNameBn: "সদস্য", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1980-01-01"),
          churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01711000000",
          shareAccount: { create: { accountNumber: `SH-${n}`, totalBalance: "5000.00", totalShares: 50, lienLockedAmount: "1000.00" } },
          savingsAccounts: { create: { accountNumber: `GS-${n}`, currentBalance: "3000.00", lienLockedAmount: "500.00" } },
        },
        include: { shareAccount: true, savingsAccounts: true },
      });
    const mem = await mk(`C${tag}1`);
    const g = await mk(`C${tag}2`);
    Object.assign(m, { member: mem.id, guarantor: g.id, share: mem.shareAccount!.id, savings: mem.savingsAccounts[0]!.id, gShare: g.shareAccount!.id });

    const past = (months: number) => addDays(today, -30 * months);
    const term = await prisma.termDepositAccount.create({
      data: {
        memberId: mem.id, accountNumber: `MSS-C${tag}-A`, schemeType: "MONTHLY_SAVINGS_SCHEME", tenureYears: 5, monthlyInstallment: "500.00", totalInstallments: 60,
        expectedMaturityAmount: "36000.00", consecutiveMissedCount: 2, unpaidLateFine: "20.00", status: "ACTIVE", startDate: past(3), maturityDate: addDays(today, 1800),
        installmentSchedule: {
          create: [1, 2, 3].map((i) => ({
            installmentNo: i, billingYear: 2026, billingMonth: i, dueDate: i < 3 ? past(3 - i) : addDays(today, 20), amountDue: "500.00", fineAssessed: i < 3 ? "10.00" : "0.00",
            status: i < 3 ? "OVERDUE" : "PENDING",
          })),
        },
      },
    });
    m.term = term.id;

    const loan = await prisma.loanAccount.create({
      data: {
        memberId: mem.id, accountNumber: `LN-C${tag}-01`, principalApproved: "1000.00", principalDisbursed: "1000.00", principalOutstanding: "1000.00", interestRate: "12.00",
        totalExpectedInterest: "20.00", tenureMonths: 2, totalInstallments: 2, monthlyInstallmentAmt: "510.00", lifecycleStatus: "OVERDUE", consecutiveMissedCount: 1,
        disbursementDate: past(2), blockedSavingsLinkAmt: "500.00",
        repaymentSchedule: {
          create: [
            { installmentNo: 1, billingYear: 2026, billingMonth: 1, dueDate: past(1), principalDue: "500.00", interestDue: "10.00", totalDue: "510.00", status: "OVERDUE" },
            { installmentNo: 2, billingYear: 2026, billingMonth: 2, dueDate: addDays(today, 25), principalDue: "500.00", interestDue: "10.00", totalDue: "510.00" },
          ],
        },
        guarantors: {
          create: [
            { guarantorMemberId: g.id, guarantorName: "G", guarantorPhone: "01711000000", pledgedShareAmount: "1000.00" },
            { guarantorMemberId: mem.id, guarantorName: "Self", guarantorPhone: "01711000000", pledgedSavingsAmt: "500.00", relationship: "SELF" },
          ],
        },
      },
    });
    m.loan = loan.id;
    // The member's own lien stays 1000 on share for the scenario; guarantor lien is the 1000 above.
    const fdr = await prisma.fdrAccount.create({
      data: { memberId: mem.id, accountNumber: `FDR-C${tag}-01`, principalAmount: "10000.00", tenureMonths: 12, interestRate: "9.00", maturityAmount: "10900.00", startDate: today, maturityDate: addDays(today, 365) },
    });
    m.fdr = fdr.id;
  });

  it("builds terminal options with quick-fill dues per code", async () => {
    const ctx = await getTerminalContext(teller, { memberNumber: `CMCCUL:M:C${tag}1` });
    expect(ctx.member.id).toBe(m.member);
    expect(ctx.options["08"]).toEqual([expect.objectContaining({ subTypeKey: "MSS_DEPOSIT", targetId: m.term, suggestedDue: expect.stringMatching(/^(1000|1500)\.00$/) })]); // 2 overdue (+1 if due this month)
    expect(ctx.options["09"][0]).toMatchObject({ subTypeKey: "TERM_DEPOSIT_FINE", suggestedDue: "20.00" });
    expect(ctx.options["02"][0]).toMatchObject({ targetId: m.loan, suggestedDue: expect.stringMatching(/^(500|1000)\.00$/) });
    expect(ctx.options["11"].map((o) => o.subTypeKey)).toEqual(["PASSBOOK_FEE", "FDR_DEPOSIT"]);
    await expect(getTerminalContext(teller, { memberNumber: "does-not-exist" })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("posts a multi-code receipt atomically: sub-ledgers, waterfall, GL, numbering, words", async () => {
    const before = { cash: await gl("1010"), share: await gl("2010"), term: await gl("2030"), fee: await gl("4050"), fdr: await gl("2040") };
    const nextNo = (await prisma.systemSetting.findUniqueOrThrow({ where: { id: "default" } })).nextReceiptNumber;
    const { receipt: posted, replay } = await createReceipt(teller, receipt([
        { rowCode: "01", subTypeKey: "SHARE_DEPOSIT", amount: "200" },
        { rowCode: "07", subTypeKey: "GENERAL_SAVINGS_DEPOSIT", amount: "৫০০" }, // Bengali digits accepted
        { rowCode: "08", subTypeKey: "MSS_DEPOSIT", targetSubAccountId: m.term, amount: "1000" },
        { rowCode: "09", subTypeKey: "TERM_DEPOSIT_FINE", targetSubAccountId: m.term, amount: "20" },
        { rowCode: "10", subTypeKey: "ADMISSION_FEE", amount: "200" },
        { rowCode: "11", subTypeKey: "FDR_DEPOSIT", targetSubAccountId: m.fdr, amount: "10000" },
      ]));
    const receiptRow = posted;
    expect(replay).toBe(false);
    expect(receiptRow.receiptNumber).toBe(String(nextNo));
    expect(receiptRow.totalAmount.toString()).toBe("11920");
    expect(receiptRow.amountInWordsEn).toMatch(/Eleven Thousand Nine Hundred Twenty/i);
    expect(receiptRow.lineItems).toHaveLength(6);

    const share = await prisma.shareAccount.findUniqueOrThrow({ where: { id: m.share } });
    expect(share.totalBalance.toString()).toBe("5200");
    expect(share.totalShares).toBe(52);
    const savings = await prisma.savingsAccount.findUniqueOrThrow({ where: { id: m.savings } });
    expect(savings.currentBalance.toString()).toBe("3500");
    const snap = await prisma.savingsDailyBalance.findUniqueOrThrow({ where: { savingsAccountId_balanceDate: { savingsAccountId: m.savings, balanceDate: today } } });
    expect(snap.closingBalance.toString()).toBe("3500"); // no earlier snapshot: seeded from the real balance

    const term = await prisma.termDepositAccount.findUniqueOrThrow({ where: { id: m.term }, include: { installmentSchedule: { orderBy: { installmentNo: "asc" } } } });
    expect(term.principalDeposited.toString()).toBe("1000");
    expect(term.paidInstallmentsCount).toBe(2);
    expect(term.consecutiveMissedCount).toBe(0);
    expect(term.unpaidLateFine.toString()).toBe("0");
    expect(term.installmentSchedule.map((r) => r.status)).toEqual(["PAID", "PAID", "PENDING"]);
    expect(term.installmentSchedule.map((r) => r.finePaid.toString())).toEqual(["10", "10", "0"]);

    const sub = await prisma.subLedgerTransaction.findMany({ where: { voucherNo: receiptRow.receiptNumber } });
    expect(sub).toHaveLength(5); // admission fee has no member sub-account
    const je = await prisma.journalEntry.findUniqueOrThrow({ where: { id: receiptRow.journalEntryId! }, include: { lines: true } });
    expect(je.totalDebit.toString()).toBe("11920");
    expect(je.totalCredit.toString()).toBe("11920");
    expect((await gl("1010")).minus(before.cash).toString()).toBe("11920");
    expect((await gl("2010")).minus(before.share).toString()).toBe("200");
    expect((await gl("2030")).minus(before.term).toString()).toBe("1000");
    expect((await gl("4050")).minus(before.fee).toString()).toBe("200");
    expect((await gl("2040")).minus(before.fdr).toString()).toBe("10000");
  });

  it("replays an idempotency key without posting twice and numbers scrolls sequentially", async () => {
    const input = receipt([{ rowCode: "01", subTypeKey: "SHARE_DEPOSIT", amount: "100" }]);
    const first = await createReceipt(teller, input);
    const again = await createReceipt(teller, input);
    expect(again.replay).toBe(true);
    expect(again.receipt.id).toBe(first.receipt.id);
    const second = await createReceipt(teller, receipt([{ rowCode: "01", subTypeKey: "SHARE_DEPOSIT", amount: "100" }]));
    expect(second.receipt.scrollNumber).toBe(first.receipt.scrollNumber + 1);
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: m.share } })).totalBalance.toString()).toBe("5400");
  });

  it("rejects overpayment, total mismatch, wrong sub-type, double FDR funding and closed periods", async () => {
    const bad = (lines: CreateReceiptInput["lineItems"], extra: Partial<CreateReceiptInput> = {}) => createReceipt(teller, receipt(lines, extra));
    await expect(bad([{ rowCode: "02", subTypeKey: "LOAN_PRINCIPAL", targetSubAccountId: m.loan, amount: "1000.01" }])).rejects.toMatchObject({ code: "OVERPAYMENT" });
    await expect(bad([{ rowCode: "01", subTypeKey: "SHARE_DEPOSIT", amount: "100" }], { expectedTotalAmount: "99.00" })).rejects.toMatchObject({ code: "TOTAL_MISMATCH" });
    await expect(bad([{ rowCode: "08", subTypeKey: "CESS_DEPOSIT", targetSubAccountId: m.term, amount: "500" }])).rejects.toMatchObject({ code: "SUBTYPE_ACCOUNT_MISMATCH" });
    await expect(bad([{ rowCode: "13", subTypeKey: "FDR_LOAN_PRINCIPAL", targetSubAccountId: m.loan, amount: "100" }])).rejects.toMatchObject({ code: "SUBTYPE_ACCOUNT_MISMATCH" });
    await expect(bad([{ rowCode: "11", subTypeKey: "FDR_DEPOSIT", targetSubAccountId: m.fdr, amount: "10000" }])).rejects.toMatchObject({ code: "FDR_ALREADY_FUNDED" });
    await expect(bad([{ rowCode: "05", subTypeKey: "SHARE_FINE", amount: "10" }])).rejects.toMatchObject({ code: "FINE_EXCEEDS_DUE" });
    await expect(bad([{ rowCode: "01", subTypeKey: "SHARE_DEPOSIT", targetSubAccountId: m.gShare, amount: "100" }])).rejects.toMatchObject({ code: "ACCOUNT_MEMBER_MISMATCH" });

    await prisma.systemSetting.update({ where: { id: "default" }, data: { closedThroughDate: today } });
    try {
      await expect(bad([{ rowCode: "01", subTypeKey: "SHARE_DEPOSIT", amount: "100" }])).rejects.toMatchObject({ statusCode: 422, code: "PERIOD_CLOSED" });
    } finally {
      await prisma.systemSetting.update({ where: { id: "default" }, data: { closedThroughDate: null } });
    }
  });

  it("settles a loan, releases guarantor and own liens, and a PIN-gated reversal restores everything", async () => {
    const gl1040 = await gl("1040");
    const { receipt: r } = await createReceipt(teller, receipt([
      { rowCode: "03", subTypeKey: "LOAN_INTEREST", targetSubAccountId: m.loan, amount: "20" },
      { rowCode: "02", subTypeKey: "LOAN_PRINCIPAL", targetSubAccountId: m.loan, amount: "1000" },
    ]));

    let loan = await prisma.loanAccount.findUniqueOrThrow({ where: { id: m.loan }, include: { guarantors: true, repaymentSchedule: true } });
    expect(loan.lifecycleStatus).toBe("SETTLED");
    expect(loan.status).toBe("CLOSED");
    expect(loan.principalOutstanding.toString()).toBe("0");
    expect(loan.paidInstallmentsCount).toBe(2);
    expect(loan.guarantors.every((g) => !g.isLienActive && g.releasedAt)).toBe(true);
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: m.gShare } })).lienLockedAmount.toString()).toBe("0");
    expect((await prisma.savingsAccount.findUniqueOrThrow({ where: { id: m.savings } })).lienLockedAmount.toString()).toBe("0");
    expect((await gl("1040")).minus(gl1040).toString()).toBe("-1000");

    await expect(reverseReceipt(teller, r.id, { reason: "Wrong member", pin: "246810" })).rejects.toBeTruthy(); // service trusts the route for role; PIN check fails for a PIN-less teller
    await expect(reverseReceipt(manager, r.id, { reason: "Wrong member", pin: "000000" })).rejects.toMatchObject({ statusCode: 401 });

    const reversed = await reverseReceipt(manager, r.id, { reason: "Keyed against the wrong member" , pin: "246810" });
    expect(reversed.status).toBe("REVERSED");
    expect(reversed.reversedById).toBe(manager.id);

    loan = await prisma.loanAccount.findUniqueOrThrow({ where: { id: m.loan }, include: { guarantors: true, repaymentSchedule: { orderBy: { installmentNo: "asc" } } } });
    expect(loan.lifecycleStatus).toBe("OVERDUE");
    expect(loan.principalOutstanding.toString()).toBe("1000");
    expect(loan.interestPaid.toString()).toBe("0");
    expect(loan.settledDate).toBeNull();
    expect(loan.repaymentSchedule.map((s) => s.status)).toEqual(["OVERDUE", "PENDING"]);
    expect(loan.guarantors.every((g) => g.isLienActive && !g.releasedAt)).toBe(true);
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: m.gShare } })).lienLockedAmount.toString()).toBe("1000");
    expect((await prisma.savingsAccount.findUniqueOrThrow({ where: { id: m.savings } })).lienLockedAmount.toString()).toBe("500");
    expect((await gl("1040")).minus(gl1040).toString()).toBe("0");

    const original = await prisma.journalEntry.findUniqueOrThrow({ where: { id: r.journalEntryId! } });
    expect(original.isReversed).toBe(true);
    const rev = await prisma.journalEntry.findFirstOrThrow({ where: { referenceType: "REVERSAL", referenceId: r.id }, include: { lines: true } });
    expect(rev.lines.find((l) => l.glAccountCode === "1010")?.credit.toString()).toBe("1020");
    const reversalRows = await prisma.subLedgerTransaction.findMany({ where: { voucherNo: r.receiptNumber, transactionType: "REVERSAL" } });
    expect(reversalRows.map((s) => s.debitAmount.toString()).sort()).toEqual(["1000", "20"]);

    await expect(reverseReceipt(manager, r.id, { reason: "Again please", pin: "246810" })).rejects.toMatchObject({ code: "ALREADY_REVERSED" });
  });

  it("blocks a reversal that would break a lien and rolls back cleanly", async () => {
    const { receipt: r } = await createReceipt(teller, receipt([{ rowCode: "07", subTypeKey: "GENERAL_SAVINGS_DEPOSIT", amount: "100" }]));
    await prisma.savingsAccount.update({ where: { id: m.savings }, data: { lienLockedAmount: "3600.00" } });
    await expect(reverseReceipt(manager, r.id, { reason: "Test lien guard", pin: "246810" })).rejects.toMatchObject({ code: "REVERSAL_BLOCKED_BY_LIEN" });
    const after = await prisma.collectionReceipt.findUniqueOrThrow({ where: { id: r.id } });
    expect(after.status).toBe("POSTED");
    await prisma.savingsAccount.update({ where: { id: m.savings }, data: { lienLockedAmount: "500.00" } });
  });

  it("edits a receipt that settled a loan: reverse + corrected post in one transaction", async () => {
    const cash0 = await gl("1010");
    const sav0 = (await prisma.savingsAccount.findUniqueOrThrow({ where: { id: m.savings } })).currentBalance;
    const { receipt: r } = await createReceipt(teller, receipt([
      { rowCode: "03", subTypeKey: "LOAN_INTEREST", targetSubAccountId: m.loan, amount: "20" },
      { rowCode: "02", subTypeKey: "LOAN_PRINCIPAL", targetSubAccountId: m.loan, amount: "1000" },
    ]));
    expect((await prisma.loanAccount.findUniqueOrThrow({ where: { id: m.loan } })).lifecycleStatus).toBe("SETTLED");

    const fixed = receipt([
      { rowCode: "03", subTypeKey: "LOAN_INTEREST", targetSubAccountId: m.loan, amount: "10" },
      { rowCode: "02", subTypeKey: "LOAN_PRINCIPAL", targetSubAccountId: m.loan, amount: "500" },
      { rowCode: "07", subTypeKey: "GENERAL_SAVINGS_DEPOSIT", amount: "100" },
    ]);
    // Wrong PIN or an invalid corrected receipt leaves the original untouched.
    await expect(correctReceipt(manager, r.id, { reason: "Typed 1000", pin: "000000", receipt: fixed })).rejects.toMatchObject({ statusCode: 401 });
    const overpay = receipt([{ rowCode: "02", subTypeKey: "LOAN_PRINCIPAL", targetSubAccountId: m.loan, amount: "5000" }]);
    await expect(correctReceipt(manager, r.id, { reason: "Typed 1000", pin: "246810", receipt: overpay })).rejects.toBeTruthy();
    expect((await prisma.collectionReceipt.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("POSTED");
    expect((await prisma.loanAccount.findUniqueOrThrow({ where: { id: m.loan } })).lifecycleStatus).toBe("SETTLED");

    const fresh = await correctReceipt(manager, r.id, { reason: "Typed 1000 instead of 500", pin: "246810", receipt: fixed });
    const old = await prisma.collectionReceipt.findUniqueOrThrow({ where: { id: r.id } });
    expect(old.status).toBe("REVERSED");
    expect(old.reversedReason).toBe(`Corrected by #${fresh.receiptNumber}: Typed 1000 instead of 500`);
    expect(fresh.remarks).toBe(`Correction of #${r.receiptNumber}: Typed 1000 instead of 500`);
    expect(fresh.totalAmount.toString()).toBe("610");

    const loan = await prisma.loanAccount.findUniqueOrThrow({ where: { id: m.loan } });
    expect(loan.principalOutstanding.toString()).toBe("500");
    expect(loan.lifecycleStatus).not.toBe("SETTLED");
    expect((await prisma.savingsAccount.findUniqueOrThrow({ where: { id: m.savings } })).currentBalance.minus(sav0).toString()).toBe("100");
    expect((await gl("1010")).minus(cash0).toString()).toBe("610"); // cash reflects only the corrected receipt
    await expect(correctReceipt(manager, r.id, { reason: "Twice", pin: "246810", receipt: fixed })).rejects.toMatchObject({ code: "ALREADY_REVERSED" });
  });

  it("refuses to post an unbalanced journal", async () => {
    await expect(
      prisma.$transaction((tx) =>
        postJournalEntryInsideTx(tx, { entryDate: today, referenceType: "MANUAL_JV", narration: "bad", createdById: teller.id, lines: [{ glAccountCode: "1010", debit: "10" }, { glAccountCode: "4090", credit: "9.99" }] }),
      ),
    ).rejects.toThrow(/UNBALANCED_JOURNAL/);
  });
});
