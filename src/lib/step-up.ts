import bcrypt from "bcryptjs";
import { writeAuditNow } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { normalizeBengaliDigits } from "@/lib/formatters";
import { HttpError } from "@/lib/rbac";
import type { SessionUser } from "@/types/auth";

export const STEP_UP_MAX_FAILURES = 5;
export const STEP_UP_WINDOW_MINUTES = 15;
const FAILURE_ACTIONS = ["CREDENTIAL_REVEAL_FAILED", "STEP_UP_FAILED"];

export interface StepUpOptions {
  /** SUPER_ADMIN may confirm with their login password instead of the PIN. */
  allowPassword: boolean;
  /** Audit action written on failure. */
  failureAction?: string;
  entityType: string;
  entityId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/**
 * Re-authenticates a signed-in user before a sensitive action (vault reveal, reversals, approvals).
 * Five failures within 15 minutes lock step-up for that user (429). Failures are audited and
 * committed independently of the caller's transaction so they can't be rolled back.
 */
export async function verifyStepUp(user: SessionUser, pinOrPassword: unknown, opts: StepUpOptions): Promise<void> {
  const since = new Date(Date.now() - STEP_UP_WINDOW_MINUTES * 60_000);
  const recentFailures = await prisma.auditLog.count({
    where: { userId: user.id, action: { in: FAILURE_ACTIONS }, createdAt: { gte: since } },
  });
  if (recentFailures >= STEP_UP_MAX_FAILURES) {
    throw new HttpError(429, "STEP_UP_LOCKED", `Too many incorrect attempts. Try again in ${STEP_UP_WINDOW_MINUTES} minutes.`);
  }

  const value = typeof pinOrPassword === "string" ? pinOrPassword : "";
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { pinHash: true, passwordHash: true } });
  let ok = false;
  if (row && value.length > 0 && value.length <= 200) {
    const pin = normalizeBengaliDigits(value); // a Bengali keyboard sends ২৪৬৮১০
    if (row.pinHash && /^\d{6}$/.test(pin)) ok = await bcrypt.compare(pin, row.pinHash);
    if (!ok && opts.allowPassword) ok = await bcrypt.compare(value, row.passwordHash);
  }
  if (ok) return;

  await writeAuditNow({
    actor: { id: user.id, role: user.role },
    action: opts.failureAction ?? "STEP_UP_FAILED",
    entityType: opts.entityType,
    entityId: opts.entityId,
    after: { attempt: recentFailures + 1, reason: row?.pinHash || opts.allowPassword ? "INCORRECT" : "NO_PIN_CONFIGURED" },
    ipAddress: opts.ipAddress,
    userAgent: opts.userAgent,
  });
  throw new HttpError(401, "STEP_UP_FAILED", "Incorrect Security PIN.");
}
