import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sanitizeForAudit } from "@/lib/audit";
import { decideRoute } from "@/lib/auth/routes";
import { assertPeriodOpen, buildMemberScopeWhere, buildReceiptScopeWhere, FiscalPeriodLockedError, requireMutationRole, requireRole } from "@/lib/rbac";
import { changeStaffStatus, createStaff } from "@/modules/staff/service";
import type { SessionUser } from "@/types/auth";

const base: SessionUser = {
  id: "u1",
  username: "x",
  fullNameEn: "X",
  fullNameBn: null,
  role: "TELLER",
  status: "ACTIVE",
  assignedAreaId: null,
  preferredLanguage: "en",
  tokenVersion: 1,
};
const as = (patch: Partial<SessionUser>): SessionUser => ({ ...base, ...patch });

describe("rbac guards", () => {
  it("requireRole enforces session, active status and role", () => {
    expect(() => requireRole(null, ["TELLER"])).toThrow(expect.objectContaining({ statusCode: 401 }));
    expect(() => requireRole(as({ status: "SUSPENDED" }), ["TELLER"])).toThrow(expect.objectContaining({ statusCode: 403 }));
    expect(() => requireRole(as({ role: "TELLER" }), ["MANAGER"])).toThrow(expect.objectContaining({ statusCode: 403 }));
    expect(requireRole(as({ role: "MANAGER" }), ["MANAGER"]).role).toBe("MANAGER");
  });

  it("AUDITOR can never pass a mutation guard, even if listed", () => {
    expect(() => requireMutationRole(as({ role: "AUDITOR" }), ["AUDITOR", "MANAGER"])).toThrow(expect.objectContaining({ statusCode: 403 }));
    expect(requireRole(as({ role: "AUDITOR" }), ["AUDITOR"]).role).toBe("AUDITOR");
    expect(decideRoute("/api/receipts", "AUDITOR", "POST")).toEqual({ kind: "forbidden" });
    expect(decideRoute("/api/receipts", "AUDITOR", "GET")).toEqual({ kind: "allow" });
    expect(decideRoute("/api/auth/signout", "AUDITOR", "POST")).toEqual({ kind: "allow" });
  });

  it("scopes field officers to their own members / area and tellers to their own receipts", () => {
    expect(buildMemberScopeWhere(as({ role: "FIELD_OFFICER", id: "fo", assignedAreaId: "a1" }))).toEqual({ OR: [{ assignedOfficerId: "fo" }, { areaId: "a1" }] });
    expect(buildMemberScopeWhere(as({ role: "FIELD_OFFICER", id: "fo" }))).toEqual({ OR: [{ assignedOfficerId: "fo" }] });
    expect(buildMemberScopeWhere(as({ role: "MANAGER" }))).toEqual({});
    expect(buildReceiptScopeWhere(as({ role: "TELLER", id: "t" }))).toEqual({ collectorId: "t" });
    expect(buildReceiptScopeWhere(as({ role: "ACCOUNTANT" }))).toEqual({});
  });

  it("rejects entries dated on or before closedThroughDate with 422", async () => {
    const db = (closed: string | null) => ({
      systemSetting: { findUnique: async () => ({ closedThroughDate: closed ? new Date(`${closed}T00:00:00Z`) : null }) },
    });
    await expect(assertPeriodOpen(db("2026-06-30"), new Date("2026-06-30T00:00:00Z"))).rejects.toBeInstanceOf(FiscalPeriodLockedError);
    await expect(assertPeriodOpen(db("2026-06-30"), new Date("2026-06-01T00:00:00Z"))).rejects.toMatchObject({ statusCode: 422 });
    await expect(assertPeriodOpen(db("2026-06-30"), new Date("2026-07-01T00:00:00Z"))).resolves.toBeUndefined();
    await expect(assertPeriodOpen(db(null), new Date("2020-01-01T00:00:00Z"))).resolves.toBeUndefined();
  });
});

describe("sanitizeForAudit", () => {
  it("redacts secret keys at any depth, case-insensitively, and makes values JSON-safe", () => {
    const out = sanitizeForAudit({
      username: "a",
      password: "p",
      nested: { PinHash: "h", list: [{ secret: "s", iv: "i", authTag: "t", ok: 1 }] },
      amount: new Prisma.Decimal("1500.5"),
      at: new Date("2026-11-11T00:00:00Z"),
      encryptedSecret: "e",
      VAULT_MASTER_KEY: "k",
    });
    expect(out).toEqual({
      username: "a",
      password: "[REDACTED]",
      nested: { PinHash: "[REDACTED]", list: [{ secret: "[REDACTED]", iv: "[REDACTED]", authTag: "[REDACTED]", ok: 1 }] },
      amount: "1500.50",
      at: "2026-11-11T00:00:00.000Z",
      encryptedSecret: "[REDACTED]",
      VAULT_MASTER_KEY: "[REDACTED]",
    });
  });
});

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `s${Date.now()}`;
const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

describe.skipIf(!reachable)("staff lifecycle", () => {
  let admin: SessionUser;
  let areaId = "";
  const userIds: string[] = [];
  let memberIds: string[] = [];

  beforeAll(async () => {
    const area = await prisma.areaCenter.create({ data: { areaCode: `AR-${tag}`, nameEn: "Test Area", nameBn: "টেস্ট", churchName: "Test Church" } });
    areaId = area.id;
    const a = await prisma.user.create({
      data: { username: `admin_${tag}`, passwordHash: "x", fullNameEn: "Admin", role: "SUPER_ADMIN" },
    });
    userIds.push(a.id);
    admin = { ...base, id: a.id, username: a.username, role: "SUPER_ADMIN" };
  });

  afterAll(async () => {
    await prisma.collectionBatch.deleteMany({ where: { officerId: { in: userIds } } });
    await prisma.member.deleteMany({ where: { id: { in: memberIds } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { entityId: { in: userIds } }] } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.areaCenter.delete({ where: { id: areaId } });
  });

  it("creates staff with hashed credentials, validates input and audits without secrets", async () => {
    const fo = await createStaff(
      admin,
      { username: `FO1_${tag}`, fullNameEn: "Officer One", role: "FIELD_OFFICER", assignedAreaId: areaId, password: "longpassword1", phone: "" },
      meta,
    );
    userIds.push(fo.id);
    expect(fo.username).toBe(`fo1_${tag}`);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: fo.id } });
    expect(row.passwordHash).toMatch(/^\$2[aby]\$12\$/);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: fo.id, action: "STAFF_CREATED" } });
    expect(JSON.stringify(audit.afterData)).not.toContain("longpassword1");
    expect((audit.afterData as Record<string, unknown>).password).toBe("[REDACTED]");

    await expect(createStaff(admin, { username: `fo1_${tag}`, fullNameEn: "Dup", role: "TELLER", password: "longpassword1" }, meta)).rejects.toMatchObject({ statusCode: 409 });
    await expect(createStaff(admin, { username: `m_${tag}`, fullNameEn: "Mgr", role: "MANAGER", password: "longpassword1" }, meta)).rejects.toThrow(/PIN/);
    await expect(createStaff(admin, { username: `f2_${tag}`, fullNameEn: "FO", role: "FIELD_OFFICER", password: "longpassword1" }, meta)).rejects.toThrow(/area/);
  });

  it("suspends a field officer atomically: revoke sessions, reassign portfolio, flag open batches, audit", async () => {
    const fo1 = userIds[1]!;
    const fo2 = await createStaff(admin, { username: `fo2_${tag}`, fullNameEn: "Officer Two", role: "FIELD_OFFICER", assignedAreaId: areaId, password: "longpassword2" }, meta);
    userIds.push(fo2.id);

    const members = await Promise.all(
      [1, 2].map((n) =>
        prisma.member.create({
          data: {
            memberNumber: `${tag}-${n}`,
            fullNameEn: `Member ${n}`,
            fullNameBn: `সদস্য ${n}`,
            fatherOrHusbandName: "Parent",
            motherName: "Mother",
            dateOfBirth: new Date("1980-01-01"),
            churchName: "Test Church",
            mobileNumber: "01711000000",
            presentAddress: "Dhaka",
            permanentAddress: "Dhaka",
            areaId,
            assignedOfficerId: fo1,
          },
        }),
      ),
    );
    memberIds = members.map((m) => m.id);
    await prisma.collectionBatch.create({ data: { batchNumber: `B-${tag}`, officerId: fo1, collectionDate: new Date("2026-11-11") } });

    const before = await prisma.user.findUniqueOrThrow({ where: { id: fo1 } });
    await expect(changeStaffStatus(admin, fo1, { status: "SUSPENDED" }, meta)).rejects.toMatchObject({ code: "REPLACEMENT_REQUIRED" });
    await expect(changeStaffStatus(admin, fo1, { status: "SUSPENDED", replacementOfficerId: admin.id }, meta)).rejects.toMatchObject({ code: "INVALID_REPLACEMENT" });

    const result = await changeStaffStatus(admin, fo1, { status: "SUSPENDED", replacementOfficerId: fo2.id, reason: "Transfer" }, meta);
    expect(result).toMatchObject({ status: "SUSPENDED", reassignedMembers: 2, flaggedBatches: 1, tokenVersion: before.tokenVersion + 1 });
    expect(await prisma.member.count({ where: { id: { in: memberIds }, assignedOfficerId: fo2.id } })).toBe(2);
    expect((await prisma.collectionBatch.findUniqueOrThrow({ where: { batchNumber: `B-${tag}` } })).status).toBe("DISCREPANCY");
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: fo1, action: "STAFF_STATUS_SUSPENDED" } });
    expect(audit).toMatchObject({ userId: admin.id, actorRole: "SUPER_ADMIN", ipAddress: "127.0.0.1", beforeData: { status: "ACTIVE" } });

    // Reactivate, then terminate; terminated is final.
    await changeStaffStatus(admin, fo1, { status: "ACTIVE" }, meta);
    await changeStaffStatus(admin, fo1, { status: "TERMINATED" }, meta);
    await expect(changeStaffStatus(admin, fo1, { status: "ACTIVE" }, meta)).rejects.toMatchObject({ code: "TERMINATED_FINAL" });
  });

  it("refuses self status changes and removing the last active Super Admin", async () => {
    await expect(changeStaffStatus(admin, admin.id, { status: "SUSPENDED" }, meta)).rejects.toMatchObject({ code: "SELF_STATUS_CHANGE" });
    const other = await prisma.user.create({ data: { username: `admin2_${tag}`, passwordHash: "x", fullNameEn: "Admin 2", role: "SUPER_ADMIN" } });
    userIds.push(other.id);
    // `admin` stays active, so suspending another Super Admin is allowed.
    await expect(changeStaffStatus(admin, other.id, { status: "SUSPENDED" }, meta)).resolves.toMatchObject({ status: "SUSPENDED" });
  });

  it("blocks suspending the only remaining Super Admin", async () => {
    const lone = await prisma.user.create({ data: { username: `lone_${tag}`, passwordHash: "x", fullNameEn: "Lone", role: "SUPER_ADMIN" } });
    userIds.push(lone.id);
    // Temporarily suspend every other active SUPER_ADMIN in the test DB.
    const others = await prisma.user.findMany({ where: { role: "SUPER_ADMIN", status: "ACTIVE", id: { not: lone.id } }, select: { id: true } });
    await prisma.user.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: "SUSPENDED" } });
    try {
      await expect(changeStaffStatus(admin, lone.id, { status: "SUSPENDED" }, meta)).rejects.toMatchObject({ code: "LAST_SUPER_ADMIN" });
    } finally {
      await prisma.user.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: "ACTIVE" } });
    }
  });
});
