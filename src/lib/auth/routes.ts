import type { Role } from "@prisma/client";

export const LOGIN_PATH = "/login";
export const FIELD_HOME = "/field";
export const BACKOFFICE_HOME = "/";

export function homeForRole(role: Role): string {
  return role === "FIELD_OFFICER" ? FIELD_HOME : BACKOFFICE_HOME;
}

const isFieldPath = (p: string) => p === FIELD_HOME || p.startsWith(`${FIELD_HOME}/`);
const isApiPath = (p: string) => p === "/api" || p.startsWith("/api/");
const isPublicPath = (p: string) => p === LOGIN_PATH || p.startsWith("/api/auth/");

export type RouteDecision =
  | { kind: "allow" }
  | { kind: "unauthorized" } // API request without a valid session → 401 JSON
  | { kind: "forbidden" } // AUDITOR attempting a mutating API call → 403 JSON
  | { kind: "redirect"; to: string };

/**
 * Coarse route-group gate run by middleware. `(field-mobile)` lives under /field and is
 * FIELD_OFFICER-only; every other page is `(backoffice)`. Fine-grained per-action checks
 * happen server-side in rbac.ts, never here alone.
 */
export function decideRoute(pathname: string, role: Role | null, method = "GET"): RouteDecision {
  if (!role) {
    if (isPublicPath(pathname)) return { kind: "allow" };
    if (isApiPath(pathname)) return { kind: "unauthorized" };
    return { kind: "redirect", to: `${LOGIN_PATH}?callbackUrl=${encodeURIComponent(pathname)}` };
  }
  if (pathname === LOGIN_PATH) return { kind: "redirect", to: homeForRole(role) };
  if (isApiPath(pathname)) {
    const readOnly = method === "GET" || method === "HEAD" || method === "OPTIONS";
    return role === "AUDITOR" && !readOnly && !isPublicPath(pathname) ? { kind: "forbidden" } : { kind: "allow" };
  }
  if (role === "FIELD_OFFICER") return isFieldPath(pathname) ? { kind: "allow" } : { kind: "redirect", to: FIELD_HOME };
  return isFieldPath(pathname) ? { kind: "redirect", to: BACKOFFICE_HOME } : { kind: "allow" };
}

/**
 * Only same-origin relative paths are honoured as post-login targets (blocks open redirects).
 * A target outside the user's route group is corrected by middleware on arrival.
 */
export function safeCallbackUrl(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return BACKOFFICE_HOME;
  const path = raw.split(/[?#]/)[0];
  return path === LOGIN_PATH || path?.startsWith("/api/") ? BACKOFFICE_HOME : raw;
}
