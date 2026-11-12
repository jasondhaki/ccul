import bcrypt from "bcryptjs";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import type { SessionUser } from "@/types/auth";

export const BCRYPT_ROUNDS = 12;
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60; // one cooperative workday

const sessionUserSelect = {
  id: true,
  username: true,
  fullNameEn: true,
  fullNameBn: true,
  role: true,
  status: true,
  assignedAreaId: true,
  preferredLanguage: true,
  tokenVersion: true,
} as const;

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});

// Compared against when the username does not exist, so response time doesn't reveal valid usernames.
const DUMMY_HASH = bcrypt.hashSync("cmccul-timing-equaliser", BCRYPT_ROUNDS);

export type LoginResult =
  | { ok: true; user: SessionUser }
  | { ok: false; reason: "INVALID" | "INACTIVE"; userId?: string; role?: SessionUser["role"] };

/** Verifies username-or-email + password. Inactive accounts are rejected even with a correct password. */
export async function verifyCredentials(input: unknown): Promise<LoginResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const login = parsed.data.username.toLowerCase();

  const found = await prisma.user.findFirst({
    where: { OR: [{ username: login }, { email: { equals: login, mode: "insensitive" } }] },
    select: { ...sessionUserSelect, passwordHash: true },
  });
  const passwordOk = await bcrypt.compare(parsed.data.password, found?.passwordHash ?? DUMMY_HASH);
  if (!found || !passwordOk) return { ok: false, reason: "INVALID", userId: found?.id, role: found?.role };

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- strip the hash before it leaves this module
  const { passwordHash, ...user } = found;
  if (user.status !== "ACTIVE") return { ok: false, reason: "INACTIVE", userId: user.id, role: user.role };
  return { ok: true, user };
}

/**
 * Instant-revocation check run on every authenticated request: the session is only valid while
 * the user is ACTIVE, its tokenVersion matches the DB, and it is younger than 8 hours.
 * Returns the fresh DB view of the user (so role/area changes apply immediately) or null.
 */
export async function revalidateSessionUser(
  token: { user?: SessionUser; loginAt?: number },
  now = Date.now(),
): Promise<SessionUser | null> {
  if (!token.user || !token.loginAt) return null;
  if (now - token.loginAt > SESSION_MAX_AGE_SECONDS * 1000) return null;
  const current = await prisma.user.findUnique({ where: { id: token.user.id }, select: sessionUserSelect });
  if (!current || current.status !== "ACTIVE" || current.tokenVersion !== token.user.tokenVersion) return null;
  return current;
}

export async function recordLoginAttempt(
  result: LoginResult,
  meta: { username: string; ipAddress?: string | null; userAgent?: string | null },
): Promise<void> {
  const userId = result.ok ? result.user.id : result.userId;
  const role = result.ok ? result.user.role : result.role;
  // AuditLog.userId is a required FK; attempts on unknown usernames have no row to attach to.
  if (!userId || !role) return;
  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      actor: { id: userId, role },
      action: result.ok ? "USER_LOGIN_SUCCESS" : "USER_LOGIN_FAILED",
      entityType: "User",
      entityId: userId,
      after: result.ok ? { username: meta.username } : { username: meta.username, reason: result.reason },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    if (result.ok) await tx.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  });
}
