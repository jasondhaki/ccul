import bcrypt from "bcryptjs";
import { z } from "zod";
import type { StaffStatus } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { BCRYPT_ROUNDS } from "@/lib/auth/credentials";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/rbac";
import type { RequestMeta } from "@/lib/http";
import type { SessionUser } from "@/types/auth";

const ROLE = z.enum(["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "TELLER", "FIELD_OFFICER", "AUDITOR"]);
const PIN_ROLES = new Set(["SUPER_ADMIN", "MANAGER"]);

export const createStaffSchema = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9._-]{3,32}$/, "3–32 characters: letters, digits, dot, dash or underscore."),
    email: z.string().trim().toLowerCase().email().optional().or(z.literal("").transform(() => undefined)),
    fullNameEn: z.string().trim().min(2).max(120),
    fullNameBn: z.string().trim().max(120).optional().or(z.literal("").transform(() => undefined)),
    phone: z
      .string()
      .trim()
      .regex(/^01[3-9]\d{8}$/, "Enter a valid Bangladesh mobile number (01XXXXXXXXX).")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    role: ROLE,
    assignedAreaId: z.string().trim().optional().or(z.literal("").transform(() => undefined)),
    password: z.string().min(10, "Password must be at least 10 characters.").max(200),
    pin: z
      .string()
      .regex(/^\d{6}$/, "PIN must be exactly 6 digits.")
      .optional()
      .or(z.literal("").transform(() => undefined)),
  })
  .superRefine((v, ctx) => {
    if (PIN_ROLES.has(v.role) && !v.pin) ctx.addIssue({ code: "custom", path: ["pin"], message: "A 6-digit Security PIN is required for this role." });
    if (v.role === "FIELD_OFFICER" && !v.assignedAreaId)
      ctx.addIssue({ code: "custom", path: ["assignedAreaId"], message: "Field Officers must be assigned to an area." });
  });

export type CreateStaffInput = z.input<typeof createStaffSchema>;

export async function createStaff(actor: SessionUser, input: unknown, meta: RequestMeta) {
  const data = createStaffSchema.parse(input);
  const [passwordHash, pinHash] = await Promise.all([
    bcrypt.hash(data.password, BCRYPT_ROUNDS),
    data.pin ? bcrypt.hash(data.pin, BCRYPT_ROUNDS) : Promise.resolve(null),
  ]);
  return prisma.$transaction(async (tx) => {
    const clash = await tx.user.findFirst({
      where: { OR: [{ username: data.username }, ...(data.email ? [{ email: data.email }] : [])] },
      select: { username: true },
    });
    if (clash) throw new HttpError(409, "DUPLICATE", clash.username === data.username ? "Username is already taken." : "Email is already in use.");
    if (data.assignedAreaId && !(await tx.areaCenter.findFirst({ where: { id: data.assignedAreaId, isActive: true } }))) {
      throw new HttpError(400, "INVALID_AREA", "Assigned area does not exist or is inactive.");
    }
    const staff = await tx.user.create({
      data: {
        username: data.username,
        email: data.email ?? null,
        fullNameEn: data.fullNameEn,
        fullNameBn: data.fullNameBn ?? null,
        phone: data.phone ?? null,
        role: data.role,
        assignedAreaId: data.assignedAreaId ?? null,
        passwordHash,
        pinHash,
      },
      select: { id: true, username: true, role: true, status: true },
    });
    // password/pin are redacted by sanitizeForAudit.
    await writeAudit(tx, { actor, action: "STAFF_CREATED", entityType: "User", entityId: staff.id, after: data, ...meta });
    return staff;
  });
}

export const changeStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "TERMINATED"]),
  replacementOfficerId: z.string().trim().min(1).optional(),
  reason: z.string().trim().max(500).optional(),
});

/**
 * Atomic suspension / termination / reactivation (auth spec §5):
 * bump tokenVersion (kills live sessions), hand the Field Officer's members to a replacement,
 * flag their OPEN batches as DISCREPANCY, and audit — all in one transaction.
 */
export async function changeStaffStatus(actor: SessionUser, targetId: string, input: unknown, meta: RequestMeta) {
  const { status: newStatus, replacementOfficerId, reason } = changeStatusSchema.parse(input);
  if (targetId === actor.id) throw new HttpError(400, "SELF_STATUS_CHANGE", "You cannot change your own account status.");

  return prisma.$transaction(async (tx) => {
    // Lock the target row so concurrent status changes serialise.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${targetId} FOR UPDATE`;
    if (locked.length === 0) throw new HttpError(404, "NOT_FOUND", "Staff member not found.");
    const target = await tx.user.findUniqueOrThrow({ where: { id: targetId }, select: { id: true, role: true, status: true, username: true } });

    if (target.status === newStatus) throw new HttpError(409, "NO_CHANGE", `Staff member is already ${newStatus}.`);
    if (target.status === "TERMINATED") throw new HttpError(409, "TERMINATED_FINAL", "Terminated accounts cannot be reactivated; create a new account.");

    if (newStatus !== "ACTIVE" && target.role === "SUPER_ADMIN") {
      const others = await tx.user.count({ where: { role: "SUPER_ADMIN", status: "ACTIVE", id: { not: targetId } } });
      if (others === 0) throw new HttpError(409, "LAST_SUPER_ADMIN", "At least one active Super Admin must remain.");
    }

    let reassignedMembers = 0;
    let flaggedBatches = 0;
    if (newStatus !== "ACTIVE" && target.role === "FIELD_OFFICER") {
      const portfolio = await tx.member.count({ where: { assignedOfficerId: targetId } });
      if (portfolio > 0) {
        if (!replacementOfficerId) {
          throw new HttpError(400, "REPLACEMENT_REQUIRED", `Choose a replacement Field Officer for ${portfolio} assigned member(s).`);
        }
        const replacement = await tx.user.findFirst({
          where: { id: replacementOfficerId, role: "FIELD_OFFICER", status: "ACTIVE", NOT: { id: targetId } },
          select: { id: true },
        });
        if (!replacement) throw new HttpError(400, "INVALID_REPLACEMENT", "Replacement must be a different, active Field Officer.");
        reassignedMembers = (
          await tx.member.updateMany({ where: { assignedOfficerId: targetId }, data: { assignedOfficerId: replacementOfficerId } })
        ).count;
      }
      flaggedBatches = (
        await tx.collectionBatch.updateMany({
          where: { officerId: targetId, status: "OPEN" },
          data: { status: "DISCREPANCY", discrepancyNotes: `Auto-flagged due to officer status change to ${newStatus}` },
        })
      ).count;
    }

    const updated = await tx.user.update({
      where: { id: targetId },
      data: { status: newStatus as StaffStatus, tokenVersion: { increment: 1 } },
      select: { id: true, status: true, tokenVersion: true },
    });

    await writeAudit(tx, {
      actor,
      action: `STAFF_STATUS_${newStatus}`,
      entityType: "User",
      entityId: targetId,
      before: { status: target.status },
      after: { status: newStatus, replacementOfficerId: replacementOfficerId ?? null, reassignedMembers, flaggedBatches, reason: reason ?? null },
      ...meta,
    });
    return { ...updated, reassignedMembers, flaggedBatches };
  });
}

/** Staff directory with portfolio counts for the management screen. */
export function listStaff() {
  return prisma.user.findMany({
    where: { id: { not: "system-scheduler" } }, // background-job actor, not a person
    orderBy: [{ status: "asc" }, { role: "asc" }, { username: "asc" }],
    select: {
      id: true,
      username: true,
      email: true,
      fullNameEn: true,
      fullNameBn: true,
      phone: true,
      role: true,
      status: true,
      lastLoginAt: true,
      assignedArea: { select: { id: true, areaCode: true, nameEn: true, nameBn: true } },
      _count: { select: { assignedMembers: true } },
    },
  });
}
