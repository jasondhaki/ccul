import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { money } from "@/lib/money";
import { previewBiannualInterest, runBiannualInterest } from "@/modules/savings/interest";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe.skipIf(!reachable)("bi-annual savings interest", () => {
  let manager: SessionUser;
  let accountant: SessionUser;
  let accountId = "";
  const d = (s: string) => new Date(`${s}T00:00:00Z`);

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null }, create: { id: "default" } });
    const mk = async (role: "MANAGER" | "ACCOUNTANT") => {
      const u = await prisma.user.create({ data: { username: `${role.toLowerCase()}_i${tag}`, passwordHash: "x", fullNameEn: role, role } });
      return { id: u.id, username: u.username, fullNameEn: role, fullNameBn: null, role, status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 } satisfies SessionUser;
    };
    manager = await mk("MANAGER");
    accountant = await mk("ACCOUNTANT");
    const m = await prisma.member.create({
      data: {
        memberNumber: `I${tag}`, fullNameEn: "Interest Member", fullNameBn: "সদস্য", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: d("1980-01-01"),
        churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01711000000",
        savingsAccounts: {
          create: {
            accountNumber: `GS-I${tag}`, currentBalance: "2000.00", interestRate: "6.00", openedDate: d("2000-12-01"),
            dailyBalanceSnapshots: {
              create: [
                { balanceDate: d("2000-12-31"), closingBalance: "1000.00" },
                { balanceDate: d("2001-01-03"), closingBalance: "1500.00" }, // before the 5th → counts for January
                { balanceDate: d("2001-02-10"), closingBalance: "800.00" }, // trough after the 5th → February minimum
                { balanceDate: d("2001-02-20"), closingBalance: "2000.00" },
              ],
            },
          },
        },
      },
      include: { savingsAccounts: true },
    });
    accountId = m.savingsAccounts[0]!.id;
  });

  it("previews the 5th-to-month-end minimum balance interest", async () => {
    const r = await previewBiannualInterest(2001, "JAN_JUN");
    const row = r.rows.find((x) => x.savingsAccountId === accountId)!;
    expect(row.months.map((m) => m.minimumBalance)).toEqual(["1500.00", "800.00", "2000.00", "2000.00", "2000.00", "2000.00"]);
    expect(row.interest).toBe("51.50"); // (1500 + 800 + 4×2000) × 6% / 12
    expect(r.complete).toBe(true);
  });

  it("posts once: credits the account, journal Dr 5010 / Cr 2020, and refuses a second run", async () => {
    await expect(runBiannualInterest(accountant, { mode: "POST", year: 2001, period: "JAN_JUN" })).rejects.toMatchObject({ statusCode: 403 });
    const exp = money((await prisma.glAccount.findUniqueOrThrow({ where: { code: "5010" } })).currentBalance);
    const r = await runBiannualInterest(manager, { mode: "POST", year: 2001, period: "JAN_JUN" });
    expect(r).toMatchObject({ mode: "POST" });
    const acc = await prisma.savingsAccount.findUniqueOrThrow({ where: { id: accountId }, include: { interestPostings: true } });
    expect(acc.currentBalance.toString()).toBe("2051.5");
    expect(acc.interestPostings[0]).toMatchObject({ halfYearPeriod: "JAN_JUN", fiscalYear: 2001 });
    expect(acc.interestPostings[0]!.interestAmount.toString()).toBe("51.5");
    const june30 = await prisma.savingsDailyBalance.findUniqueOrThrow({ where: { savingsAccountId_balanceDate: { savingsAccountId: accountId, balanceDate: d("2001-06-30") } } });
    expect(june30.closingBalance.toString()).toBe("2051.5");
    expect(money((await prisma.glAccount.findUniqueOrThrow({ where: { code: "5010" } })).currentBalance).minus(exp).gte("51.50")).toBe(true);
    const again = await previewBiannualInterest(2001, "JAN_JUN");
    expect(again.rows.find((x) => x.savingsAccountId === accountId)!.alreadyPosted).toBe(true);
    await expect(runBiannualInterest(manager, { mode: "POST", year: 2001, period: "JAN_JUN" })).rejects.toMatchObject({ code: "NOTHING_TO_POST" });
  });

  it("refuses to post a half-year that has not ended", async () => {
    await expect(runBiannualInterest(manager, { mode: "POST", year: 2099, period: "JUL_DEC" })).rejects.toMatchObject({ code: "PERIOD_NOT_COMPLETE" });
  });
});
