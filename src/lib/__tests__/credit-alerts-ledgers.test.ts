import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { businessToday, isoDate, utcDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { getGlLedger, getJournal, loadStatement, parseLedgerAccounts } from "@/modules/accounting/statements";
import { createReceipt, createReceiptSchema } from "@/modules/collections/service";
import { creditAlertText, sendCreditAlerts } from "@/modules/notifications/credit-alerts";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe("credit alert template", () => {
  it("matches the required wording exactly", () => {
    expect(creditAlertText({ accountNo: "S16267", amount: "100.00", date: utcDate(2026, 10, 27), balance: "8727.00", signature: "The MCCHS Ltd." }))
      .toBe("Dear A/C holder - A/C #S16267 has been credited Tk.100.00 on 27/10/2026. Current Balance: 8727.00 (The MCCHS Ltd.)");
  });
});

describe("ledger head selection", () => {
  it("resolves presets, validates codes and refuses mixed categories", () => {
    expect(parseLedgerAccounts("penalty")).toEqual(["4020", "4030", "4040"]);
    expect(parseLedgerAccounts(null)).toEqual(["4010", "4015", "4018"]);
    expect(parseLedgerAccounts("1010")).toEqual(["1010"]);
    expect(() => parseLedgerAccounts("9999")).toThrow(/Unknown GL head/);
    expect(() => parseLedgerAccounts("1010,4010")).toThrow(/same type/);
  });
});

describe.skipIf(!reachable)("credit SMS on posting, GL ledger & journal (DB)", () => {
  const today = businessToday();
  let teller: SessionUser;
  let memberId = "";
  let receiptNo = "";
  let feeBefore: Awaited<ReturnType<typeof getGlLedger>>;

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null, smsNotificationsEnabled: true }, create: { id: "default" } });
    const t = await prisma.user.create({ data: { username: `t_sms${tag}`, passwordHash: "x", fullNameEn: "T", role: "TELLER" } });
    teller = { id: t.id, username: t.username, fullNameEn: "T", fullNameBn: null, role: "TELLER", status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };
    const m = await prisma.member.create({
      data: {
        memberNumber: `S${tag}`, fullNameEn: "Sms Member", fullNameBn: "সদস্য", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1980-01-01"),
        churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01712345678",
        shareAccount: { create: { accountNumber: `SH-S${tag}`, totalBalance: "1000.00", totalShares: 10 } },
        savingsAccounts: { create: { accountNumber: `GS-S${tag}`, currentBalance: "8627.00" } },
      },
    });
    memberId = m.id;
    feeBefore = await getGlLedger(["4050"], today, today);
    const lines = [
      { rowCode: "01" as const, subTypeKey: "SHARE_DEPOSIT", amount: "200" },
      { rowCode: "07" as const, subTypeKey: "GENERAL_SAVINGS_DEPOSIT", amount: "100" },
      { rowCode: "10" as const, subTypeKey: "ADMISSION_FEE", amount: "50" },
    ];
    const { receipt } = await createReceipt(teller, createReceiptSchema.parse({ idempotencyKey: randomUUID(), memberId, receiptDate: isoDate(today), paymentMode: "CASH", lineItems: lines, expectedTotalAmount: "350.00" }));
    receiptNo = receipt.receiptNumber;
  });

  it("sends one 'credited' SMS per deposit account with the post-transaction balance, and none for fees", async () => {
    const res = await sendCreditAlerts([receiptNo]);
    expect(res.map((r) => r.accountNo).sort()).toEqual([`GS-S${tag}`, `SH-S${tag}`]);
    expect(res.every((r) => r.status === "SENT")).toBe(true);
    const logs = await prisma.notificationLog.findMany({ where: { memberId, triggerReason: "RECEIPT_CONFIRMATION" }, select: { messageBody: true } });
    const d = isoDate(today).split("-").reverse().join("/");
    expect(logs.map((l) => l.messageBody).sort()).toEqual([
      `Dear A/C holder - A/C #GS-S${tag} has been credited Tk.100.00 on ${d}. Current Balance: 8727.00 (The MCCHS Ltd.)`,
      `Dear A/C holder - A/C #SH-S${tag} has been credited Tk.200.00 on ${d}. Current Balance: 1200.00 (The MCCHS Ltd.)`,
    ]);
  });

  it("sends nothing when SMS is switched off", async () => {
    await prisma.systemSetting.update({ where: { id: "default" }, data: { smsNotificationsEnabled: false } });
    try {
      expect((await sendCreditAlerts([receiptNo])).every((r) => r.status === "DISABLED")).toBe(true);
    } finally {
      await prisma.systemSetting.update({ where: { id: "default" }, data: { smsNotificationsEnabled: true } });
    }
  });

  it("shows the fee in its GL ledger with a credit-side running balance", async () => {
    const after = await getGlLedger(["4050"], today, today);
    expect(money(after.totalCredit).minus(feeBefore.totalCredit).toFixed(2)).toBe("50.00");
    expect(money(after.closingBalance).minus(feeBefore.closingBalance).toFixed(2)).toBe("50.00");
    expect(after.rows.at(-1)!.balance).toBe(after.closingBalance);
  });

  it("lists the receipt's journal entry with balanced lines in the day's journal", async () => {
    const j = await getJournal(today, today);
    const entry = j.entries.find((e) => e.narration.includes(receiptNo));
    expect(entry).toBeDefined();
    const dr = entry!.lines.reduce((s, l) => s.plus(l.debit), money(0));
    const cr = entry!.lines.reduce((s, l) => s.plus(l.credit), money(0));
    expect(dr.toFixed(2)).toBe("350.00");
    expect(cr.toFixed(2)).toBe("350.00");
    expect(j.totalDebit).toBe(j.totalCredit);
    const loaded = await loadStatement("journal", null, isoDate(today));
    expect(loaded.kind === "journal" && loaded.data.from).toBe(isoDate(today)); // journal defaults to a single day
  });
});
