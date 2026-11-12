import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { recordLoginAttempt, revalidateSessionUser, verifyCredentials } from "@/lib/auth/credentials";
import { decideRoute, safeCallbackUrl } from "@/lib/auth/routes";

describe("route-group policy", () => {
  it("sends anonymous page visits to /login with a callback, and anonymous API calls get 401", () => {
    expect(decideRoute("/members", null)).toEqual({ kind: "redirect", to: "/login?callbackUrl=%2Fmembers" });
    expect(decideRoute("/api/members", null)).toEqual({ kind: "unauthorized" });
    expect(decideRoute("/login", null)).toEqual({ kind: "allow" });
    expect(decideRoute("/api/auth/session", null)).toEqual({ kind: "allow" });
  });
  it("keeps field officers in /field and back-office roles out of it", () => {
    expect(decideRoute("/collections/new", "FIELD_OFFICER")).toEqual({ kind: "redirect", to: "/field" });
    expect(decideRoute("/field/due-list", "FIELD_OFFICER")).toEqual({ kind: "allow" });
    expect(decideRoute("/fieldwork", "FIELD_OFFICER")).toEqual({ kind: "redirect", to: "/field" });
    expect(decideRoute("/field", "TELLER")).toEqual({ kind: "redirect", to: "/" });
    expect(decideRoute("/accounting", "AUDITOR")).toEqual({ kind: "allow" });
    expect(decideRoute("/login", "MANAGER")).toEqual({ kind: "redirect", to: "/" });
    expect(decideRoute("/login", "FIELD_OFFICER")).toEqual({ kind: "redirect", to: "/field" });
  });
  it("rejects open-redirect callback URLs", () => {
    expect(safeCallbackUrl("/members?q=1")).toBe("/members?q=1");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/login", "/api/x", "", null]) {
      expect(safeCallbackUrl(bad)).toBe("/");
    }
  });
});

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `a${Date.now()}`;
const PASSWORD = "Correct-Horse-9";

describe.skipIf(!reachable)("credential verification & instant revocation", () => {
  let userId = "";
  beforeAll(async () => {
    const u = await prisma.user.create({
      data: {
        username: `teller_${tag}`,
        email: `Teller_${tag}@example.test`,
        passwordHash: await bcrypt.hash(PASSWORD, 12),
        fullNameEn: "Test Teller",
        role: "TELLER",
      },
    });
    userId = u.id;
  });
  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  });

  it("accepts username (case-insensitive) or email with the right password", async () => {
    const byName = await verifyCredentials({ username: `TELLER_${tag}`, password: PASSWORD });
    expect(byName.ok && byName.user.id).toBe(userId);
    const byEmail = await verifyCredentials({ username: `teller_${tag}@example.test`, password: PASSWORD });
    expect(byEmail.ok).toBe(true);
    if (byName.ok) expect(byName.user).not.toHaveProperty("passwordHash");
  });

  it("rejects wrong passwords, unknown users and malformed input identically", async () => {
    expect(await verifyCredentials({ username: `teller_${tag}`, password: "wrong" })).toMatchObject({ ok: false, reason: "INVALID" });
    expect(await verifyCredentials({ username: "nobody_here", password: PASSWORD })).toEqual({ ok: false, reason: "INVALID" });
    expect(await verifyCredentials({ username: "", password: "" })).toEqual({ ok: false, reason: "INVALID" });
  });

  it("audits success and failure, and stamps lastLoginAt", async () => {
    await recordLoginAttempt(await verifyCredentials({ username: `teller_${tag}`, password: PASSWORD }), { username: `teller_${tag}` });
    await recordLoginAttempt(await verifyCredentials({ username: `teller_${tag}`, password: "nope" }), { username: `teller_${tag}` });
    const actions = (await prisma.auditLog.findMany({ where: { userId }, select: { action: true, afterData: true } })).map((a) => a.action);
    expect(actions.sort()).toEqual(["USER_LOGIN_FAILED", "USER_LOGIN_SUCCESS"]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).lastLoginAt).not.toBeNull();
  });

  it("invalidates live sessions on tokenVersion bump, suspension, and after 8 hours", async () => {
    const login = await verifyCredentials({ username: `teller_${tag}`, password: PASSWORD });
    if (!login.ok) throw new Error("login failed");
    const token = { user: login.user, loginAt: Date.now() };
    expect(await revalidateSessionUser(token)).toMatchObject({ id: userId });
    expect(await revalidateSessionUser(token, Date.now() + 8 * 3600 * 1000 + 1)).toBeNull();

    await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED", tokenVersion: { increment: 1 } } });
    expect(await revalidateSessionUser(token)).toBeNull();
    expect(await verifyCredentials({ username: `teller_${tag}`, password: PASSWORD })).toMatchObject({ ok: false, reason: "INACTIVE" });

    // Re-activated: the old token stays dead (version moved on); a fresh login works.
    await prisma.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
    expect(await revalidateSessionUser(token)).toBeNull();
    const again = await verifyCredentials({ username: `teller_${tag}`, password: PASSWORD });
    expect(again.ok && (await revalidateSessionUser({ user: again.user, loginAt: Date.now() }))).toMatchObject({ id: userId });
  });
});
