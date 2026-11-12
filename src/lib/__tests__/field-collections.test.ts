import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { businessToday } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { verifyBatch, verifyBatchSchema, type VerifyBatchInput } from "@/modules/collections/batches";
import { getFieldDueList, getMyBatches, stageBatchItem, stageItemSchema, submitBatch, type StageItemInput } from "@/modules/collections/field";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe.skipIf(!reachable)("field officer staging & batch reconciliation (Phase 6.1–6.2)", () => {
  let fo: SessionUser;
  let other: SessionUser;
  let manager: SessionUser;
  let submittedId = "";
  const ids = { member: "", outsider: "", share: "", savings: "" };
  const session = (u: { id: string; username: string }, areaId: string): SessionUser => ({
    id: u.id, username: u.username, fullNameEn: "FO", fullNameBn: null, role: "FIELD_OFFICER", status: "ACTIVE", assignedAreaId: areaId, preferredLanguage: "en", tokenVersion: 1,
  });
  const stage = async (v: Partial<StageItemInput>, as = fo) =>
    stageBatchItem(as, stageItemSchema.parse({ idempotencyKey: randomUUID(), memberId: ids.member, paymentMode: "CASH", lineItems: [{ rowCode: "07", subTypeKey: "GENERAL_SAVINGS_DEPOSIT", amount: "500" }], expectedTotalAmount: "500", ...v }));
  const gl = async (code: string) => money((await prisma.glAccount.findUniqueOrThrow({ where: { code } })).currentBalance);

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null }, create: { id: "default" } });
    const [areaA, areaB] = await Promise.all(["A", "B"].map((x) => prisma.areaCenter.create({ data: { areaCode: `FLD${x}-${tag}`, nameEn: x, nameBn: x, churchName: "C" } })));
    const u1 = await prisma.user.create({ data: { username: `fo_a${tag}`, passwordHash: "x", fullNameEn: "FO A", role: "FIELD_OFFICER", assignedAreaId: areaA!.id } });
    const u2 = await prisma.user.create({ data: { username: `fo_b${tag}`, passwordHash: "x", fullNameEn: "FO B", role: "FIELD_OFFICER", assignedAreaId: areaB!.id } });
    const mu = await prisma.user.create({ data: { username: `mg_f${tag}`, passwordHash: "x", fullNameEn: "Mgr", role: "MANAGER" } });
    manager = { ...session(mu, ""), role: "MANAGER", assignedAreaId: null };
    fo = session(u1, areaA!.id);
    other = session(u2, areaB!.id);
    const mk = (n: string, areaId: string) =>
      prisma.member.create({
        data: {
          memberNumber: n, fullNameEn: `Field ${n}`, fullNameBn: "সদস্য", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1980-01-01"),
          churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01711000000", areaId,
          shareAccount: { create: { accountNumber: `SH-${n}`, totalBalance: "1000.00", totalShares: 10, unpaidShareFine: "20.00" } },
          savingsAccounts: { create: { accountNumber: `GS-${n}`, currentBalance: "100.00" } },
        },
        include: { shareAccount: true, savingsAccounts: true },
      });
    const m = await mk(`F${tag}`, areaA!.id);
    const o = await mk(`G${tag}`, areaB!.id);
    Object.assign(ids, { member: m.id, outsider: o.id, share: m.shareAccount!.id, savings: m.savingsAccounts[0]!.id });
  });

  it("stages into an auto-created OPEN batch without touching the ledger", async () => {
    const [cash, savingsBefore, receipts] = await Promise.all([gl("1010"), prisma.savingsAccount.findUniqueOrThrow({ where: { id: ids.savings } }), prisma.collectionReceipt.count()]);
    const { item, replay } = await stage({});
    expect(replay).toBe(false);
    expect(item.provisionalSlipNo).toMatch(/^FS-\d{8}-[A-Z0-9]+-1-001$/);
    expect(item.batch.status).toBe("OPEN");
    expect(item.batch.collectionDate.toISOString().slice(0, 10)).toBe(businessToday().toISOString().slice(0, 10));
    const batch = await prisma.collectionBatch.findUniqueOrThrow({ where: { id: item.batchId } });
    expect(batch.totalExpectedCash.toString()).toBe("500");
    expect((await gl("1010")).eq(cash)).toBe(true);
    expect((await prisma.savingsAccount.findUniqueOrThrow({ where: { id: ids.savings } })).currentBalance.toString()).toBe(savingsBefore.currentBalance.toString());
    expect(await prisma.collectionReceipt.count()).toBe(receipts);
  });

  it("replays an idempotency key without double counting", async () => {
    const key = randomUUID();
    const first = await stage({ idempotencyKey: key, lineItems: [{ rowCode: "01", subTypeKey: "SHARE_DEPOSIT", amount: "100" }], expectedTotalAmount: "100" });
    const again = await stage({ idempotencyKey: key, lineItems: [{ rowCode: "01", subTypeKey: "SHARE_DEPOSIT", amount: "100" }], expectedTotalAmount: "100" });
    expect(again.replay).toBe(true);
    expect(again.item.id).toBe(first.item.id);
    expect((await prisma.collectionBatch.findUniqueOrThrow({ where: { id: first.item.batchId } })).totalExpectedCash.toString()).toBe("600");
  });

  it("does not count MFS collections as cash to hand over", async () => {
    await expect(stage({ paymentMode: "MFS_BKASH" })).rejects.toThrow(); // TrxID required
    const { item } = await stage({ paymentMode: "MFS_BKASH", externalTrxId: "BK123" });
    expect((await prisma.collectionBatch.findUniqueOrThrow({ where: { id: item.batchId } })).totalExpectedCash.toString()).toBe("600");
  });

  it("enforces area scope, counter-only codes and engine rules at staging time", async () => {
    await expect(stage({ memberId: ids.outsider })).rejects.toMatchObject({ statusCode: 404 });
    await expect(stage({ lineItems: [{ rowCode: "10", subTypeKey: "ADMISSION_FEE", amount: "100" }], expectedTotalAmount: "100" })).rejects.toMatchObject({ code: "COUNTER_ONLY" });
    await expect(stage({ expectedTotalAmount: "501" })).rejects.toMatchObject({ code: "TOTAL_MISMATCH" });
    // Unpaid share fine is 20.00: 15 + 15 across two slips must fail on the second (dry run includes pending slips).
    await stage({ lineItems: [{ rowCode: "05", subTypeKey: "SHARE_FINE", amount: "15" }], expectedTotalAmount: "15" });
    await expect(stage({ lineItems: [{ rowCode: "05", subTypeKey: "SHARE_FINE", amount: "15" }], expectedTotalAmount: "15" })).rejects.toMatchObject({ code: "FINE_EXCEEDS_DUE" });
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: ids.share } })).unpaidShareFine.toString()).toBe("20"); // dry run rolled back
  });

  it("lists only in-scope members and marks today's collections", async () => {
    const rows = await getFieldDueList(fo);
    expect(rows.some((r) => r.id === ids.outsider)).toBe(false);
    expect(rows.find((r) => r.id === ids.member)?.collectedToday).toBe("1115.00");
  });

  it("submits OPEN → SUBMITTED once; later collections open a new batch", async () => {
    const [open] = await getMyBatches(fo);
    expect(open?.status).toBe("OPEN");
    await expect(submitBatch(other, open!.id)).rejects.toMatchObject({ statusCode: 404 });
    expect((await submitBatch(fo, open!.id)).status).toBe("SUBMITTED");
    submittedId = open!.id;
    await expect(submitBatch(fo, open!.id)).rejects.toMatchObject({ code: "BATCH_NOT_OPEN" });
    const { item } = await stage({});
    expect(item.batchId).not.toBe(open!.id);
    expect(item.batch.batchNumber).toMatch(/-2$/);
  });

  const verify = async (v: Partial<VerifyBatchInput>) => verifyBatch(manager, submittedId, verifyBatchSchema.parse({ action: "POST", totalSubmittedCash: "615", ...v }));

  it("refuses to post a cash variance silently and checks the note count", async () => {
    await expect(verify({ action: "FLAG", totalSubmittedCash: "600" })).rejects.toThrow(); // FLAG needs a note
    await expect(verify({ totalSubmittedCash: "600" })).rejects.toMatchObject({ code: "CASH_VARIANCE" });
    await expect(verify({ denominations: { "500": 1, "100": 1 }, looseCash: "10" })).rejects.toMatchObject({ code: "DENOMINATION_MISMATCH" });
    const flagged = await verify({ action: "FLAG", totalSubmittedCash: "600", discrepancyNotes: "Officer short by 15 taka" });
    expect(flagged.status).toBe("DISCREPANCY");
    expect(await prisma.collectionReceipt.count({ where: { reconciliationBatchId: submittedId } })).toBe(0);
  });

  it("posts every slip atomically and books the accepted shortage", async () => {
    const before = { cash: await gl("1010"), mfs: await gl("1030"), exp: await gl("5090"), savings: (await prisma.savingsAccount.findUniqueOrThrow({ where: { id: ids.savings } })).currentBalance };
    const posted = await verify({ totalSubmittedCash: "600", denominations: { "500": 1, "50": 2 }, discrepancyNotes: "Officer short by 15 taka", acceptVariance: true });
    expect(posted.status).toBe("VERIFIED");
    expect(posted.items.every((i) => i.receiptNumber)).toBe(true);
    const receipts = await prisma.collectionReceipt.findMany({ where: { reconciliationBatchId: submittedId } });
    expect(receipts).toHaveLength(4);
    expect(receipts.every((r) => r.collectorId === fo.id && r.receiptDate.getTime() === businessToday().getTime())).toBe(true);
    expect((await gl("1010")).minus(before.cash).toFixed(2)).toBe("600.00"); // 615 cash slips − 15 shortage
    expect((await gl("1030")).minus(before.mfs).toFixed(2)).toBe("500.00");
    expect((await gl("5090")).minus(before.exp).toFixed(2)).toBe("15.00");
    const savings = await prisma.savingsAccount.findUniqueOrThrow({ where: { id: ids.savings } });
    expect(money(savings.currentBalance).minus(money(before.savings)).toFixed(2)).toBe("1000.00"); // 500 cash + 500 bKash
    expect((await prisma.shareAccount.findUniqueOrThrow({ where: { id: ids.share } })).unpaidShareFine.toString()).toBe("5");
    await expect(verify({})).rejects.toMatchObject({ code: "BATCH_NOT_REVIEWABLE" });
  });
});
