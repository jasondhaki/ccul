import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { assignOfficerArea, createArea, listAreas, updateArea } from "@/modules/areas/service";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-8);
const meta = { ipAddress: null, userAgent: "vitest" };

describe.skipIf(!reachable)("area centers", () => {
  let actor: SessionUser;
  let foId = "";
  let tellerId = "";
  const areaIds: string[] = [];
  let memberId = "";

  beforeAll(async () => {
    const mgr = await prisma.user.create({ data: { username: `mgr_a${tag}`, passwordHash: "x", fullNameEn: "Mgr", role: "MANAGER" } });
    const fo = await prisma.user.create({ data: { username: `fo_a${tag}`, passwordHash: "x", fullNameEn: "FO", role: "FIELD_OFFICER" } });
    const teller = await prisma.user.create({ data: { username: `tl_a${tag}`, passwordHash: "x", fullNameEn: "T", role: "TELLER" } });
    foId = fo.id;
    tellerId = teller.id;
    actor = { id: mgr.id, username: mgr.username, fullNameEn: "Mgr", fullNameBn: null, role: "MANAGER", status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };
  });

  afterAll(async () => {
    if (memberId) await prisma.member.delete({ where: { id: memberId } });
    const users = [actor.id, foId, tellerId];
    await prisma.auditLog.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.areaCenter.deleteMany({ where: { id: { in: areaIds } } });
  });

  it("creates areas with normalised codes and rejects duplicates / bad input", async () => {
    const a = await createArea(actor, { areaCode: `mirpur-${tag}`, nameEn: "Mirpur Zone", nameBn: "মিরপুর জোন", churchName: "St. Joseph", meetingDay: "MONDAY" }, meta);
    areaIds.push(a.id);
    expect(a.areaCode).toBe(`MIRPUR-${tag}`);
    await expect(createArea(actor, { areaCode: `MIRPUR-${tag}`, nameEn: "Dup", nameBn: "ডুপ", churchName: "Church" }, meta)).rejects.toMatchObject({ statusCode: 409 });
    await expect(createArea(actor, { areaCode: "bad code!", nameEn: "Valid", nameBn: "বৈধ", churchName: "Church" }, meta)).rejects.toThrow(/capital letters/);
    expect(await prisma.auditLog.count({ where: { entityId: a.id, action: "AREA_CREATED" } })).toBe(1);
  });

  it("assigns only active field officers to active areas", async () => {
    const areaId = areaIds[0]!;
    await assignOfficerArea(actor, { officerId: foId, areaId }, meta);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: foId } })).assignedAreaId).toBe(areaId);
    const listed = (await listAreas()).find((a) => a.id === areaId);
    expect(listed?.officers.map((o) => o.id)).toEqual([foId]);
    await expect(assignOfficerArea(actor, { officerId: tellerId, areaId }, meta)).rejects.toMatchObject({ code: "NOT_FIELD_OFFICER" });
    await expect(assignOfficerArea(actor, { officerId: foId, areaId: "missing" }, meta)).rejects.toMatchObject({ code: "INVALID_AREA" });
  });

  it("blocks deactivating an area with active members; deactivation unassigns officers", async () => {
    const areaId = areaIds[0]!;
    const m = await prisma.member.create({
      data: {
        memberNumber: `A${tag}`,
        fullNameEn: "M",
        fullNameBn: "ম",
        fatherOrHusbandName: "F",
        motherName: "M",
        dateOfBirth: new Date("1990-01-01"),
        churchName: "St. Joseph",
        presentAddress: "Dhaka",
        permanentAddress: "Dhaka",
        mobileNumber: "01711000000",
        areaId,
      },
    });
    memberId = m.id;
    await expect(updateArea(actor, areaId, { isActive: false }, meta)).rejects.toMatchObject({ code: "AREA_HAS_MEMBERS" });
    await prisma.member.update({ where: { id: m.id }, data: { status: "CLOSED" } });
    await updateArea(actor, areaId, { isActive: false, nameEn: "Mirpur (closed)" }, meta);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: foId } })).assignedAreaId).toBeNull();
    expect((await prisma.areaCenter.findUniqueOrThrow({ where: { id: areaId } })).nameEn).toBe("Mirpur (closed)");
  });
});
