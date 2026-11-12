import { Prisma, type Role } from "@prisma/client";
import type { SessionUser } from "@/types/auth";

/** Error carrying an HTTP status; route handlers map it straight to a JSON response. */
export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export class UnauthenticatedError extends HttpError {
  constructor(message = "Sign in to continue.") {
    super(401, "UNAUTHENTICATED", message);
  }
}

export class ForbiddenError extends HttpError {
  constructor(message = "You do not have permission to perform this action.") {
    super(403, "FORBIDDEN", message);
  }
}

export class FiscalPeriodLockedError extends HttpError {
  constructor(closedThrough: Date) {
    super(422, "PERIOD_CLOSED", `Fiscal period is locked through ${closedThrough.toISOString().slice(0, 10)}.`);
  }
}

export const ALL_ROLES: readonly Role[] = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "TELLER", "FIELD_OFFICER", "AUDITOR"];

/** Throws 401/403 unless the user is ACTIVE and holds one of `allowedRoles`. */
export function requireRole(user: SessionUser | null | undefined, allowedRoles: readonly Role[]): SessionUser {
  if (!user) throw new UnauthenticatedError();
  if (user.status !== "ACTIVE") throw new ForbiddenError("Account is inactive or session has expired.");
  if (!allowedRoles.includes(user.role)) throw new ForbiddenError(`Role ${user.role} is not authorized for this operation.`);
  return user;
}

/** AUDITOR is read-only everywhere: every mutating endpoint calls this (requireRole excludes it too). */
export function requireMutationRole(user: SessionUser | null | undefined, allowedRoles: readonly Role[]): SessionUser {
  return requireRole(user, allowedRoles.filter((r) => r !== "AUDITOR"));
}

/** FIELD_OFFICER sees only members assigned to them or to their area. Never trust client-supplied scope. */
export function buildMemberScopeWhere(user: SessionUser): Prisma.MemberWhereInput {
  if (user.role === "FIELD_OFFICER") {
    const or: Prisma.MemberWhereInput[] = [{ assignedOfficerId: user.id }];
    if (user.assignedAreaId) or.push({ areaId: user.assignedAreaId });
    return { OR: or };
  }
  return {};
}

/** TELLER sees only their own scroll; FIELD_OFFICER only receipts they collected. */
export function buildReceiptScopeWhere(user: SessionUser): Prisma.CollectionReceiptWhereInput {
  return user.role === "TELLER" || user.role === "FIELD_OFFICER" ? { collectorId: user.id } : {};
}

type SettingsReader = { systemSetting: { findUnique: (args: { where: { id: string } }) => Promise<{ closedThroughDate: Date | null } | null> } };

/** Rejects (HTTP 422) any financial entry dated on or before SystemSetting.closedThroughDate. Call inside the posting transaction. */
export async function assertPeriodOpen(db: SettingsReader, transactionDate: Date): Promise<void> {
  const setting = await db.systemSetting.findUnique({ where: { id: "default" } });
  const closed = setting?.closedThroughDate;
  if (closed && transactionDate.toISOString().slice(0, 10) <= closed.toISOString().slice(0, 10)) {
    throw new FiscalPeriodLockedError(closed);
  }
}
