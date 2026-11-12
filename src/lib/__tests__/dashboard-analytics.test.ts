import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { utcDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { getDashboardAnalytics, growthPercent, horizonBuckets, weekStart, type DashboardAnalytics } from "@/modules/dashboard/service";
import { getSystemActor } from "@/modules/jobs/service";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe("dashboard horizon maths", () => {
  it("starts the business week on Saturday", () => {
    expect(weekStart(utcDate(2026, 11, 11)).toISOString().slice(0, 10)).toBe("2026-11-07"); // Wed → Sat
    expect(weekStart(utcDate(2026, 11, 7)).toISOString().slice(0, 10)).toBe("2026-11-07"); // Sat → itself
    expect(weekStart(utcDate(2026, 11, 13)).toISOString().slice(0, 10)).toBe("2026-11-07"); // Fri → prior Sat
  });

  it("builds the spec'd x-axis for every horizon", () => {
    const d = utcDate(2026, 11, 11);
    const daily = horizonBuckets("daily", d);
    expect(daily).toHaveLength(30);
    expect(daily.at(-1)).toMatchObject({ labelEn: "Nov 11", labelBn: "১১ নভে" });
    expect(horizonBuckets("weekly", d)).toHaveLength(12);
    expect(horizonBuckets("weekly", d).at(-1)!.start.toISOString().slice(0, 10)).toBe("2026-11-07");
    expect(horizonBuckets("monthly", d).map((b) => b.labelEn)).toEqual(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    expect(horizonBuckets("quarterly", d).map((b) => b.end.toISOString().slice(0, 10))).toEqual(["2026-03-31", "2026-06-30", "2026-09-30", "2026-12-31"]);
    expect(horizonBuckets("yearly", d).map((b) => b.labelEn)).toEqual(["2022", "2023", "2024", "2025", "2026"]);
  });

  it("computes growth and refuses to divide by an empty prior period", () => {
    expect(growthPercent(money("1084.00"), money("1000.00"))).toBe("8.40");
    expect(growthPercent(money("500.00"), money("1000.00"))).toBe("-50.00");
    expect(growthPercent(money("500.00"), money("0"))).toBeNull();
  });
});

// Wednesday 14 Mar 2018 — far from seeded data; all assertions are before/after deltas so reruns stay green.
const D = utcDate(2018, 3, 14);

describe.skipIf(!reachable)("getDashboardAnalytics", () => {
  let before: DashboardAnalytics;
  let after: DashboardAnalytics;

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: {}, create: { id: "default" } });
    const actor = await getSystemActor();
    before = await getDashboardAnalytics("daily", D);

    const m = await prisma.member.create({
      data: {
        memberNumber: `D${tag}`, fullNameEn: "Dash Member", fullNameBn: "ড্যাশ সদস্য", mobileNumber: "01799" + tag.slice(-6).padStart(6, "0"),
        fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1980-01-01"), churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", admissionDate: utcDate(2017, 1, 1),
      },
    });
    // Above every scroll already on this date, so earlier runs' receipts never outrank this run's in "latest 10".
    const top = await prisma.collectionReceipt.aggregate({ where: { receiptDate: D }, _max: { scrollNumber: true } });
    const scroll = Math.max(900000, top._max.scrollNumber ?? 0) + 10;
    const receipt = (n: number, total: string, lines: { rowCode: string; amount: string }[], status: "POSTED" | "REVERSED" = "POSTED") =>
      prisma.collectionReceipt.create({
        data: {
          idempotencyKey: randomUUID(), receiptNumber: `T${tag}-${n}`, scrollNumber: scroll + n, receiptDate: D, memberId: m.id, totalAmount: total,
          amountInWordsEn: "-", amountInWordsBn: "-", collectorId: actor.id, status,
          lineItems: { create: lines.map((l) => ({ ...l, subTypeKey: "X", descriptionEn: "-", descriptionBn: "-", glAccountCode: "2010" })) },
        },
      });
    await receipt(1, "1000.00", [{ rowCode: "01", amount: "1000.00" }]);
    await receipt(2, "500.00", [{ rowCode: "07", amount: "500.00" }]);
    await receipt(3, "999.00", [{ rowCode: "01", amount: "999.00" }], "REVERSED");
    const voucher = (n: number, voucherType: "LOAN_DISBURSEMENT" | "BANK_CONTRA", amount: string) =>
      prisma.paymentVoucher.create({
        data: {
          idempotencyKey: randomUUID(), voucherNumber: `TV${tag}-${n}`, voucherDate: D, voucherType, payeeName: "P", amount, amountInWordsEn: "-", amountInWordsBn: "-",
          narration: "test", debitGlCode: "1040", creditGlCode: "1010", preparedById: actor.id,
        },
      });
    await voucher(1, "LOAN_DISBURSEMENT", "700.00");
    await voucher(2, "BANK_CONTRA", "5000.00");
    after = await getDashboardAnalytics("daily", D);
  });

  const delta = (a: string, b: string) => money(a).minus(money(b)).toFixed(2);

  it("counts only POSTED receipts in today's collection", () => {
    expect(delta(after.kpiCards.todayCollectionBdt, before.kpiCards.todayCollectionBdt)).toBe("1500.00");
    expect(after.kpiCards.todayReceiptCount - before.kpiCards.todayReceiptCount).toBe(2);
    expect(delta(after.kpiCards.weeklyCollectionBdt, before.kpiCards.weeklyCollectionBdt)).toBe("1500.00");
    expect(delta(after.kpiCards.yearlyCollectionBdt, before.kpiCards.yearlyCollectionBdt)).toBe("1500.00");
  });

  it("charts outflows excluding bank contra and nets them against collections", () => {
    const a = after.timeSeries.at(-1)!;
    const b = before.timeSeries.at(-1)!;
    expect(a.labelEn).toBe("Mar 14");
    expect(delta(a.collectionsBdt, b.collectionsBdt)).toBe("1500.00");
    expect(delta(a.disbursementsAndWithdrawalsBdt, b.disbursementsAndWithdrawalsBdt)).toBe("700.00");
    expect(delta(a.netCashflowBdt, b.netCashflowBdt)).toBe("800.00");
  });

  it("breaks the day down by receipt head with percentages summing to ~100", () => {
    const amt = (r: DashboardAnalytics, code: string) => r.receiptCodeBreakdown.find((x) => x.rowCode === code)?.amountBdt ?? "0.00";
    expect(delta(amt(after, "01"), amt(before, "01"))).toBe("1000.00");
    expect(delta(amt(after, "07"), amt(before, "07"))).toBe("500.00");
    const pct = after.receiptCodeBreakdown.reduce((t, r) => t.plus(money(r.percentage)), money(0));
    expect(pct.minus(100).abs().lte("0.15")).toBe(true);
  });

  it("lists the day's receipts newest scroll first, reversed ones included", () => {
    const mine = after.recentReceipts.filter((r) => r.receiptNumber.startsWith(`T${tag}-`));
    expect(mine.map((r) => r.receiptNumber)).toEqual([`T${tag}-3`, `T${tag}-2`, `T${tag}-1`]);
    expect(mine[0]!.status).toBe("REVERSED");
  });
});
