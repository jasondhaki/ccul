import { z } from "zod";
import type { CredentialCategory, Prisma, Role } from "@prisma/client";
import { writeAudit, writeAuditNow } from "@/lib/audit";
import { decryptVaultSecret, encryptVaultSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { formatDateBd } from "@/lib/formatters";
import { ForbiddenError, HttpError } from "@/lib/rbac";
import { verifyStepUp } from "@/lib/step-up";
import type { RequestMeta } from "@/lib/http";
import type { SessionUser } from "@/types/auth";

export const MASKED_SECRET = "••••••••••••";
export const VAULT_ROLES: readonly Role[] = ["SUPER_ADMIN", "MANAGER"];
const CATEGORIES = ["BANKING", "MFS_MERCHANT", "GOVT_PORTAL", "SMS_GATEWAY", "SERVER_IT", "SOCIAL_MEDIA", "OTHER"] as const;

/** Columns safe to send to a browser. encryptedSecret / iv / authTag are never selected here. */
const metadataSelect = {
  id: true,
  title: true,
  category: true,
  serviceUrl: true,
  usernameOrId: true,
  recoveryPhoneOrEmail: true,
  notes: true,
  allowedRoles: true,
  lastRotatedAt: true,
} satisfies Prisma.CredentialVaultSelect;

type MetadataRow = Prisma.CredentialVaultGetPayload<{ select: typeof metadataSelect }>;

export interface MaskedCredential {
  id: string;
  title: string;
  category: CredentialCategory;
  serviceUrl: string | null;
  usernameOrId: string;
  maskedSecret: typeof MASKED_SECRET;
  recoveryPhoneOrEmail: string | null;
  notes: string | null;
  allowedRoles: Role[];
  lastRotatedAt: string; // DD-MM-YYYY
}

const toMasked = (r: MetadataRow): MaskedCredential => ({
  ...r,
  maskedSecret: MASKED_SECRET,
  lastRotatedAt: formatDateBd(r.lastRotatedAt, "en"),
});

/** SUPER_ADMIN sees every row; MANAGER only rows that list MANAGER; anyone else is refused. */
function visibilityWhere(user: SessionUser): Prisma.CredentialVaultWhereInput {
  if (user.role === "SUPER_ADMIN") return {};
  if (user.role === "MANAGER") return { allowedRoles: { has: "MANAGER" } };
  throw new ForbiddenError("The Credential Vault is restricted to Super Admins and permitted Managers.");
}

async function findVisible(user: SessionUser, id: string) {
  const row = await prisma.credentialVault.findFirst({ where: { id, ...visibilityWhere(user) }, select: metadataSelect });
  if (!row) throw new HttpError(404, "NOT_FOUND", "Credential not found.");
  return row;
}

const requireSuperAdmin = (user: SessionUser) => {
  if (user.role !== "SUPER_ADMIN") throw new ForbiddenError("Only a Super Admin can create, rotate or delete vault credentials.");
};

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal("").transform(() => undefined));

// SUPER_ADMIN always retains access; MANAGER is the only role that may be added.
const allowedRoles = z.array(z.enum(["SUPER_ADMIN", "MANAGER"])).transform((r) => Array.from(new Set<Role>(["SUPER_ADMIN", ...r])));
const metadataFields = z.object({
  title: z.string().trim().min(2).max(150),
  category: z.enum(CATEGORIES),
  serviceUrl: z.string().trim().url().max(500).optional().or(z.literal("").transform(() => undefined)),
  usernameOrId: z.string().trim().min(1).max(200),
  recoveryPhoneOrEmail: optionalText(200),
  notes: optionalText(2000),
  allowedRoles,
});
const secretField = z.string().min(1, "Secret is required.").max(4096);
const pinField = { pinOrPassword: z.string().min(1).max(200) };

export const createCredentialSchema = metadataFields.extend({ allowedRoles: allowedRoles.default(["SUPER_ADMIN"]), secret: secretField, ...pinField });
export const updateCredentialSchema = metadataFields.partial().extend({ secret: secretField.optional(), ...pinField });
export const revealSchema = z.object({ pinOrPassword: z.string().max(200), reason: optionalText(500) });

export async function listCredentials(user: SessionUser, category?: string): Promise<MaskedCredential[]> {
  const cat = category && (CATEGORIES as readonly string[]).includes(category) ? (category as CredentialCategory) : undefined;
  const rows = await prisma.credentialVault.findMany({
    where: { ...visibilityWhere(user), ...(cat ? { category: cat } : {}) },
    orderBy: [{ category: "asc" }, { title: "asc" }],
    select: metadataSelect,
  });
  return rows.map(toMasked);
}

export async function createCredential(actor: SessionUser, input: unknown, meta: RequestMeta): Promise<MaskedCredential> {
  requireSuperAdmin(actor);
  const { secret, pinOrPassword, ...fields } = createCredentialSchema.parse(input);
  await verifyStepUp(actor, pinOrPassword, { allowPassword: true, entityType: "CredentialVault", entityId: "new", ...meta });
  return prisma.$transaction(async (tx) => {
    const row = await tx.credentialVault.create({
      data: { ...fields, ...encryptVaultSecret(secret), updatedById: actor.id },
      select: metadataSelect,
    });
    await writeAudit(tx, { actor, action: "CREDENTIAL_CREATED", entityType: "CredentialVault", entityId: row.id, after: fields, ...meta });
    return toMasked(row);
  });
}

/** Metadata edit and/or secret rotation (fresh IV every time). */
export async function updateCredential(actor: SessionUser, id: string, input: unknown, meta: RequestMeta): Promise<MaskedCredential> {
  requireSuperAdmin(actor);
  const { secret, pinOrPassword, ...fields } = updateCredentialSchema.parse(input);
  const before = await findVisible(actor, id);
  await verifyStepUp(actor, pinOrPassword, { allowPassword: true, entityType: "CredentialVault", entityId: id, ...meta });
  return prisma.$transaction(async (tx) => {
    const row = await tx.credentialVault.update({
      where: { id },
      data: { ...fields, ...(secret ? { ...encryptVaultSecret(secret), lastRotatedAt: new Date() } : {}), updatedById: actor.id },
      select: metadataSelect,
    });
    await writeAudit(tx, {
      actor,
      action: secret ? "CREDENTIAL_ROTATED" : "CREDENTIAL_UPDATED",
      entityType: "CredentialVault",
      entityId: id,
      before,
      after: { ...fields, secretRotated: Boolean(secret) },
      ...meta,
    });
    return toMasked(row);
  });
}

export async function deleteCredential(actor: SessionUser, id: string, input: unknown, meta: RequestMeta): Promise<void> {
  requireSuperAdmin(actor);
  const { pinOrPassword } = z.object(pinField).parse(input);
  const before = await findVisible(actor, id);
  await verifyStepUp(actor, pinOrPassword, { allowPassword: true, entityType: "CredentialVault", entityId: id, ...meta });
  await prisma.$transaction(async (tx) => {
    await tx.credentialVault.delete({ where: { id } });
    await writeAudit(tx, { actor, action: "CREDENTIAL_DELETED", entityType: "CredentialVault", entityId: id, before, ...meta });
  });
}

/**
 * Step-up reveal (auth spec §4.3): role/visibility check → PIN (or SUPER_ADMIN password) →
 * synchronous CREDENTIAL_REVEALED audit commit → plaintext returned to the caller only after that.
 */
export async function revealCredential(actor: SessionUser, id: string, input: unknown, meta: RequestMeta): Promise<{ secret: string }> {
  const { pinOrPassword, reason } = revealSchema.parse(input);
  const meta2 = { ...meta, entityType: "CredentialVault", entityId: id };
  const row = await findVisible(actor, id);
  await verifyStepUp(actor, pinOrPassword, { allowPassword: actor.role === "SUPER_ADMIN", failureAction: "CREDENTIAL_REVEAL_FAILED", ...meta2 });

  const sealed = await prisma.credentialVault.findUniqueOrThrow({ where: { id }, select: { encryptedSecret: true, iv: true, authTag: true } });
  let secret: string;
  try {
    secret = decryptVaultSecret(sealed);
  } catch {
    await writeAuditNow({ actor, action: "CREDENTIAL_INTEGRITY_FAILURE", entityType: "CredentialVault", entityId: id, after: { title: row.title }, ...meta });
    throw new HttpError(500, "VAULT_INTEGRITY_FAILURE", "This credential failed its integrity check and cannot be revealed.");
  }
  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      actor,
      action: "CREDENTIAL_REVEALED",
      entityType: "CredentialVault",
      entityId: id,
      after: { title: row.title, category: row.category, revealedBy: actor.username, reason: reason ?? null },
      ...meta,
    });
  });
  return { secret };
}

export interface AccessLogEntry {
  id: string;
  action: string;
  at: string;
  username: string;
  fullNameEn: string;
  role: Role;
  reason: string | null;
  ipAddress: string | null;
}

/** Inline access history (reveals, failures, rotations) for one credential. */
export async function credentialAccessLog(user: SessionUser, id: string): Promise<AccessLogEntry[]> {
  await findVisible(user, id);
  const rows = await prisma.auditLog.findMany({
    where: { entityType: "CredentialVault", entityId: id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, action: true, createdAt: true, actorRole: true, afterData: true, ipAddress: true, user: { select: { username: true, fullNameEn: true } } },
  });
  return rows.map((r) => {
    const after = (r.afterData ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      action: r.action,
      at: r.createdAt.toISOString(),
      username: r.user.username,
      fullNameEn: r.user.fullNameEn,
      role: r.actorRole,
      reason: typeof after.reason === "string" ? after.reason : null,
      ipAddress: r.ipAddress,
    };
  });
}
