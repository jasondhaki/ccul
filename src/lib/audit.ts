import { Prisma, type Role } from "@prisma/client";
import { prisma } from "@/lib/db";

const REDACTED_KEYS = new Set(
  ["password", "passwordHash", "pin", "pinHash", "secret", "encryptedSecret", "iv", "authTag", "VAULT_MASTER_KEY", "pinOrPassword"].map((k) =>
    k.toLowerCase(),
  ),
);

/** Recursively replaces secret-bearing keys with "[REDACTED]" and makes Decimal/Date/BigInt JSON-safe. */
export function sanitizeForAudit(value: unknown): Prisma.InputJsonValue | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Prisma.Decimal.isDecimal(value)) return (value as Prisma.Decimal).toFixed(2);
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map((v) => sanitizeForAudit(v));
  if (typeof value === "object") {
    const out: Record<string, Prisma.InputJsonValue | null> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = REDACTED_KEYS.has(k.toLowerCase()) ? "[REDACTED]" : sanitizeForAudit(v);
    }
    return out;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return String(value);
}

export interface AuditEntry {
  actor: { id: string; role: Role };
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
}

type AuditClient = Pick<Prisma.TransactionClient, "auditLog">;

/** Writes one AuditLog row. Pass the transaction client so the audit commits/rolls back with the mutation. */
export async function writeAudit(db: AuditClient, entry: AuditEntry) {
  const json = (v: unknown) => {
    const s = sanitizeForAudit(v);
    return s === null ? Prisma.DbNull : s;
  };
  return db.auditLog.create({
    data: {
      userId: entry.actor.id,
      actorRole: entry.actor.role,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      beforeData: entry.before === undefined ? Prisma.DbNull : json(entry.before),
      afterData: entry.after === undefined ? Prisma.DbNull : json(entry.after),
      ipAddress: entry.ipAddress ?? null,
      userAgent: entry.userAgent?.slice(0, 500) ?? null,
    },
  });
}

/** Standalone audit write (its own implicit transaction) for events with no accompanying mutation. */
export function writeAuditNow(entry: AuditEntry) {
  return writeAudit(prisma, entry);
}
