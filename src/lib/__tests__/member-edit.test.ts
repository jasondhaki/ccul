import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { businessToday, isoDate } from "@/lib/interest-calculator";
import { createReceipt, createReceiptSchema } from "@/modules/collections/service";
import { deleteMember, enrollMember, updateMember } from "@/modules/members/service";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const meta = { ipAddress: null, userAgent: null };
const tag = `${Date.now()}`.slice(-7);

describe.skipIf(!reachable)("member edit & delete", () => {
  let manager: SessionUser;
  const base = {
    fullNameEn: "Edit Test", fullNameBn: "সম্পাদনা", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: "01-01-1985", gender: "MALE",
    churchName: "Tejgaon Church", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01712345678", nidOrBirthCertNo: "1234567890",
    nominees: [{ fullName: "Mary", relationship: "Spouse", address: "Dhaka", sharePercentage: "100" }],
  };
  const enroll = (n: string) => enrollMember(manager, { ...base, memberNumber: n }, {}, meta);

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null }, create: { id: "default" } });
    const u = await prisma.user.create({ data: { username: `m_e${tag}`, passwordHash: "x", pinHash: bcrypt.hashSync("246810", 4), fullNameEn: "M", role: "MANAGER" } });
    manager = { id: u.id, username: u.username, fullNameEn: "M", fullNameBn: null, role: "MANAGER", status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };
  });

  it("updates details, status and replaces nominees (Σ 100%), keeping the member number", async () => {
    const { id } = await enroll(`E${tag}1`);
    await updateMember(manager, id, {
      ...base, fullNameEn: "Edited Name", mobileNumber: "০১৮১২৩৪৫৬৭৮", email: "", status: "INACTIVE",
      nominees: [{ fullName: "A", relationship: "Son", address: "X", sharePercentage: "60" }, { fullName: "B", relationship: "Daughter", address: "Y", sharePercentage: "40" }],
    }, {}, meta);
    const m = await prisma.member.findUniqueOrThrow({ where: { id }, include: { nominees: true } });
    expect(m).toMatchObject({ memberNumber: `E${tag}1`, fullNameEn: "Edited Name", mobileNumber: "01812345678", email: null, status: "INACTIVE" });
    expect(m.nominees.map((n) => n.sharePercentage.toString()).sort()).toEqual(["40", "60"]);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "UPDATE_MEMBER" } })).toBe(1);

    await updateMember(manager, id, { ...base, status: "CLOSED" }, {}, meta);
    expect((await prisma.member.findUniqueOrThrow({ where: { id } })).closedDate).not.toBeNull();

    await expect(updateMember(manager, id, { ...base, status: "ACTIVE", nominees: [{ ...base.nominees[0], sharePercentage: "90" }] }, {}, meta)).rejects.toBeTruthy();
    expect((await prisma.member.findUniqueOrThrow({ where: { id } })).status).toBe("CLOSED"); // invalid edit changed nothing
  });

  it("deletes only a member with no history, PIN-gated", async () => {
    const fresh = await enroll(`E${tag}2`);
    await expect(deleteMember(manager, fresh.id, { reason: "Duplicate enrollment", pin: "111111" }, meta)).rejects.toMatchObject({ statusCode: 401 });
    await deleteMember(manager, fresh.id, { reason: "Duplicate enrollment", pin: "246810" }, meta);
    expect(await prisma.member.findUnique({ where: { id: fresh.id } })).toBeNull();
    expect(await prisma.savingsAccount.count({ where: { accountNumber: `GS-E${tag}2` } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: fresh.id, action: "DELETE_MEMBER" } })).toBe(1);

    const used = await enroll(`E${tag}3`);
    await createReceipt(manager, createReceiptSchema.parse({
      idempotencyKey: randomUUID(), memberId: used.id, receiptDate: isoDate(businessToday()), paymentMode: "CASH", expectedTotalAmount: "100",
      lineItems: [{ rowCode: "07", subTypeKey: "GENERAL_SAVINGS_DEPOSIT", amount: "100" }],
    }));
    await expect(deleteMember(manager, used.id, { reason: "Try to delete", pin: "246810" }, meta)).rejects.toMatchObject({ code: "MEMBER_HAS_HISTORY" });
    expect(await prisma.member.findUnique({ where: { id: used.id } })).not.toBeNull();
  });
});
