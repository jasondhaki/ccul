import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getSessionUser } from "@/auth";
import { HttpError, requireMutationRole, requireRole } from "@/lib/rbac";
import type { Role } from "@prisma/client";
import type { SessionUser } from "@/types/auth";

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export async function getRequestMeta(): Promise<RequestMeta> {
  const h = await headers();
  return {
    ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip"),
    userAgent: h.get("user-agent"),
  };
}

/** Session user with role check (mutating=true also excludes AUDITOR). Throws HttpError. */
export async function requireSession(roles: readonly Role[], { mutating = false } = {}): Promise<SessionUser> {
  const user = await getSessionUser();
  return mutating ? requireMutationRole(user, roles) : requireRole(user, roles);
}

/** Maps HttpError / ZodError to JSON responses; anything else is a logged 500 with no internals leaked. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof HttpError) return NextResponse.json({ error: err.code, message: err.message }, { status: err.statusCode });
  if (err instanceof ZodError) {
    return NextResponse.json({ error: "VALIDATION", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 400 });
  }
  console.error(err);
  return NextResponse.json({ error: "INTERNAL", message: "Unexpected server error." }, { status: 500 });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, "BAD_JSON", "Request body must be valid JSON.");
  }
}

/** Headers for any response that carries vault data. */
export const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate, private" };
