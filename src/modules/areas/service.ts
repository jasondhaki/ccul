import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/rbac";
import type { RequestMeta } from "@/lib/http";
import type { SessionUser } from "@/types/auth";

export const AREA_MANAGER_ROLES = ["SUPER_ADMIN", "MANAGER"] as const;
const WEEKDAYS = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"] as const;

const areaFields = z.object({
  areaCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,30}$/, "Use 2–30 capital letters, digits or dashes (e.g. TEJGAON)."),
  nameEn: z.string().trim().min(2).max(150),
  nameBn: z.string().trim().min(2).max(150),
  churchName: z.string().trim().min(2).max(150),
  meetingDay: z.enum(WEEKDAYS).nullable().optional().or(z.literal("").transform(() => null)),
});
export const createAreaSchema = areaFields;
export const updateAreaSchema = areaFields.partial().extend({ isActive: z.boolean().optional() });

export function listAreas({ activeOnly = false } = {}) {
  return prisma.areaCenter.findMany({
    where: activeOnly ? { isActive: true } : {},
    orderBy: [{ isActive: "desc" }, { areaCode: "asc" }],
    select: {
      id: true,
      areaCode: true,
      nameEn: true,
      nameBn: true,
      churchName: true,
      meetingDay: true,
      isActive: true,
      officers: { where: { role: "FIELD_OFFICER" }, select: { id: true, username: true, fullNameEn: true, fullNameBn: true, status: true } },
      _count: { select: { members: { where: { status: "ACTIVE" } } } },
    },
  });
}

const duplicate = (e: unknown) => typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";

export async function createArea(actor: SessionUser, input: unknown, meta: RequestMeta) {
  const data = createAreaSchema.parse(input);
  try {
    return await prisma.$transaction(async (tx) => {
      const area = await tx.areaCenter.create({ data: { ...data, meetingDay: data.meetingDay ?? null } });
      await writeAudit(tx, { actor, action: "AREA_CREATED", entityType: "AreaCenter", entityId: area.id, after: data, ...meta });
      return area;
    });
  } catch (e) {
    if (duplicate(e)) throw new HttpError(409, "DUPLICATE", "Area code is already in use.");
    throw e;
  }
}

export async function updateArea(actor: SessionUser, id: string, input: unknown, meta: RequestMeta) {
  const data = updateAreaSchema.parse(input);
  try {
    return await prisma.$transaction(async (tx) => {
      const before = await tx.areaCenter.findUnique({ where: { id } });
      if (!before) throw new HttpError(404, "NOT_FOUND", "Area not found.");
      if (data.isActive === false && before.isActive) {
        const active = await tx.member.count({ where: { areaId: id, status: "ACTIVE" } });
        if (active > 0) throw new HttpError(409, "AREA_HAS_MEMBERS", `Move the ${active} active member(s) to another area before deactivating it.`);
        await tx.user.updateMany({ where: { assignedAreaId: id }, data: { assignedAreaId: null } });
      }
      const area = await tx.areaCenter.update({ where: { id }, data });
      await writeAudit(tx, { actor, action: "AREA_UPDATED", entityType: "AreaCenter", entityId: id, before, after: data, ...meta });
      return area;
    });
  } catch (e) {
    if (duplicate(e)) throw new HttpError(409, "DUPLICATE", "Area code is already in use.");
    throw e;
  }
}

export const assignOfficerSchema = z.object({ officerId: z.string().min(1), areaId: z.string().min(1).nullable() });

/**
 * Sets a Field Officer's area. Takes effect on their next request (rbac scope reads the fresh
 * DB value each request), so no session revocation is needed.
 */
export async function assignOfficerArea(actor: SessionUser, input: unknown, meta: RequestMeta) {
  const { officerId, areaId } = assignOfficerSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const officer = await tx.user.findUnique({ where: { id: officerId }, select: { id: true, role: true, status: true, assignedAreaId: true } });
    if (!officer || officer.role !== "FIELD_OFFICER") throw new HttpError(400, "NOT_FIELD_OFFICER", "Only Field Officers can be assigned to an area.");
    if (officer.status !== "ACTIVE") throw new HttpError(409, "OFFICER_INACTIVE", "This Field Officer is not active.");
    if (areaId && !(await tx.areaCenter.findFirst({ where: { id: areaId, isActive: true } }))) {
      throw new HttpError(400, "INVALID_AREA", "Area does not exist or is inactive.");
    }
    await tx.user.update({ where: { id: officerId }, data: { assignedAreaId: areaId } });
    await writeAudit(tx, {
      actor,
      action: "OFFICER_AREA_ASSIGNED",
      entityType: "User",
      entityId: officerId,
      before: { assignedAreaId: officer.assignedAreaId },
      after: { assignedAreaId: areaId },
      ...meta,
    });
    return { officerId, areaId };
  });
}
