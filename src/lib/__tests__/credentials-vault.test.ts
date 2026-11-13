import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { decryptVaultSecret, encryptVaultSecret } from "@/lib/crypto";
import {
  createCredential,
  credentialAccessLog,
  deleteCredential,
  listCredentials,
  MASKED_SECRET,
  revealCredential,
  updateCredential,
} from "@/modules/credentials/service";
import type { SessionUser } from "@/types/auth";

describe("AES-256-GCM vault crypto", () => {
  it("round-trips with a fresh 12-byte IV and 16-byte tag every time", () => {
    const a = encryptVaultSecret("bKash#Merchant-PIN 2026 — গোপন");
    const b = encryptVaultSecret("bKash#Merchant-PIN 2026 — গোপন");
    expect(Buffer.from(a.iv, "hex")).toHaveLength(12);
    expect(Buffer.from(a.authTag, "hex")).toHaveLength(16);
    expect(a.iv).not.toBe(b.iv);
    expect(a.encryptedSecret).not.toBe(b.encryptedSecret);
    expect(decryptVaultSecret(a)).toBe("bKash#Merchant-PIN 2026 — গোপন");
  });

  it("detects tampering with ciphertext, tag or IV", () => {
    const p = encryptVaultSecret("secret-value");
    const flip = (hex: string) => (hex[0] === "a" ? "b" : "a") + hex.slice(1);
    expect(() => decryptVaultSecret({ ...p, encryptedSecret: flip(p.encryptedSecret) })).toThrow();
    expect(() => decryptVaultSecret({ ...p, authTag: flip(p.authTag) })).toThrow();
    expect(() => decryptVaultSecret({ ...p, iv: flip(p.iv) })).toThrow();
    expect(() => decryptVaultSecret({ ...p, authTag: p.authTag.slice(0, 8) })).toThrow(/MALFORMED/);
  });

  it("refuses to run without a valid 64-hex master key", () => {
    const saved = process.env.VAULT_MASTER_KEY;
    try {
      process.env.VAULT_MASTER_KEY = "abc";
      expect(() => encryptVaultSecret("x")).toThrow(/VAULT_MASTER_KEY/);
    } finally {
      process.env.VAULT_MASTER_KEY = saved;
    }
  });
});

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `v${Date.now()}`;
const meta = { ipAddress: "10.0.0.5", userAgent: "vitest" };
const PIN = "135790";
const PASSWORD = "Admin-Password-1";

describe.skipIf(!reachable)("credentials vault service", () => {
  let admin: SessionUser;
  let manager: SessionUser;
  let teller: SessionUser;
  const ids: string[] = [];
  let sharedId = "";
  let adminOnlyId = "";

  const mk = async (role: SessionUser["role"], withPin: boolean): Promise<SessionUser> => {
    const u = await prisma.user.create({
      data: {
        username: `${role.toLowerCase()}_${tag}`,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        pinHash: withPin ? await bcrypt.hash(PIN, 4) : null,
        fullNameEn: role,
        role,
      },
    });
    ids.push(u.id);
    return { id: u.id, username: u.username, fullNameEn: u.fullNameEn, fullNameBn: null, role, status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };
  };

  beforeAll(async () => {
    admin = await mk("SUPER_ADMIN", true);
    manager = await mk("MANAGER", true);
    teller = await mk("TELLER", false);
  });

  afterAll(async () => {
    await prisma.credentialVault.deleteMany({ where: { updatedById: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  });

  it("creates encrypted rows only with a valid PIN, and stores no plaintext", async () => {
    const base = { category: "BANKING", usernameOrId: "CMCCUL-DHAKA-1207", serviceUrl: "https://corp.example-bank.test" };
    await expect(createCredential(admin, { ...base, title: "Bank", secret: "s3cret!", pinOrPassword: "000000" }, meta)).rejects.toMatchObject({ statusCode: 401 });
    await expect(createCredential(manager, { ...base, title: "Bank", secret: "s3cret!", pinOrPassword: PIN }, meta)).rejects.toMatchObject({ statusCode: 403 });

    const shared = await createCredential(admin, { ...base, title: `Shared ${tag}`, secret: "s3cret!", allowedRoles: ["MANAGER"], pinOrPassword: PIN }, meta);
    const adminOnly = await createCredential(admin, { ...base, title: `AdminOnly ${tag}`, category: "SERVER_IT", secret: "root-pw", pinOrPassword: PASSWORD }, meta);
    sharedId = shared.id;
    adminOnlyId = adminOnly.id;
    expect(shared.allowedRoles.sort()).toEqual(["MANAGER", "SUPER_ADMIN"]);
    expect(adminOnly.allowedRoles).toEqual(["SUPER_ADMIN"]);
    expect(shared.maskedSecret).toBe(MASKED_SECRET);

    const raw = await prisma.credentialVault.findUniqueOrThrow({ where: { id: sharedId } });
    expect(raw.encryptedSecret).not.toContain(Buffer.from("s3cret!").toString("hex"));
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: sharedId, action: "CREDENTIAL_CREATED" } });
    expect(JSON.stringify(audit.afterData)).not.toContain("s3cret!");
  });

  it("lists masked metadata only, scoped by role", async () => {
    const adminList = (await listCredentials(admin)).filter((c) => c.title.endsWith(tag));
    expect(adminList).toHaveLength(2);
    for (const c of adminList) {
      expect(c).not.toHaveProperty("encryptedSecret");
      expect(c).not.toHaveProperty("iv");
      expect(c).not.toHaveProperty("authTag");
      expect(c.maskedSecret).toBe(MASKED_SECRET);
      expect(c.lastRotatedAt).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    }
    expect((await listCredentials(manager)).filter((c) => c.title.endsWith(tag)).map((c) => c.id)).toEqual([sharedId]);
    expect((await listCredentials(admin, "SERVER_IT")).filter((c) => c.title.endsWith(tag)).map((c) => c.id)).toEqual([adminOnlyId]);
    await expect(listCredentials(teller)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("reveals only after PIN step-up and a committed CREDENTIAL_REVEALED audit row", async () => {
    await expect(revealCredential(manager, adminOnlyId, { pinOrPassword: PIN }, meta)).rejects.toMatchObject({ statusCode: 404 });
    await expect(revealCredential(teller, sharedId, { pinOrPassword: PIN }, meta)).rejects.toMatchObject({ statusCode: 403 });
    // Managers must use the PIN; their password is not accepted.
    await expect(revealCredential(manager, sharedId, { pinOrPassword: PASSWORD }, meta)).rejects.toMatchObject({ statusCode: 401 });

    expect(await revealCredential(manager, sharedId, { pinOrPassword: PIN, reason: "Monthly reconciliation" }, meta)).toEqual({ secret: "s3cret!" });
    expect(await revealCredential(admin, adminOnlyId, { pinOrPassword: PASSWORD }, meta)).toEqual({ secret: "root-pw" });

    const revealed = await prisma.auditLog.findFirstOrThrow({ where: { entityId: sharedId, action: "CREDENTIAL_REVEALED", userId: manager.id } });
    expect(revealed.afterData).toMatchObject({ title: `Shared ${tag}`, category: "BANKING", revealedBy: manager.username, reason: "Monthly reconciliation" });
    expect(JSON.stringify(revealed.afterData)).not.toContain("s3cret!");
    expect(await prisma.auditLog.count({ where: { entityId: sharedId, action: "CREDENTIAL_REVEAL_FAILED", userId: manager.id } })).toBe(1);

    expect(await revealCredential(manager, sharedId, { pinOrPassword: "১৩৫৭৯০" }, meta)).toEqual({ secret: "s3cret!" }); // PIN typed on a Bengali keyboard

    const log = await credentialAccessLog(manager, sharedId);
    expect(log.map((e) => e.action)).toEqual(expect.arrayContaining(["CREDENTIAL_REVEALED", "CREDENTIAL_REVEAL_FAILED", "CREDENTIAL_CREATED"]));
  });

  it("rotates with a fresh IV, and detects a tampered row on reveal", async () => {
    const before = await prisma.credentialVault.findUniqueOrThrow({ where: { id: sharedId } });
    await updateCredential(admin, sharedId, { secret: "rotated-pw", pinOrPassword: PIN }, meta);
    const after = await prisma.credentialVault.findUniqueOrThrow({ where: { id: sharedId } });
    expect(after.iv).not.toBe(before.iv);
    expect(after.lastRotatedAt.getTime()).toBeGreaterThan(before.lastRotatedAt.getTime());
    expect(await revealCredential(admin, sharedId, { pinOrPassword: PIN }, meta)).toEqual({ secret: "rotated-pw" });

    // Metadata-only edit keeps the secret and allowed roles intact unless provided.
    await updateCredential(admin, sharedId, { notes: "updated", pinOrPassword: PIN }, meta);
    expect((await listCredentials(manager)).some((c) => c.id === sharedId && c.notes === "updated")).toBe(true);

    await prisma.credentialVault.update({ where: { id: adminOnlyId }, data: { authTag: "00".repeat(16) } });
    await expect(revealCredential(admin, adminOnlyId, { pinOrPassword: PIN }, meta)).rejects.toMatchObject({ code: "VAULT_INTEGRITY_FAILURE" });
    expect(await prisma.auditLog.count({ where: { entityId: adminOnlyId, action: "CREDENTIAL_INTEGRITY_FAILURE" } })).toBe(1);
  });

  it("locks step-up after 5 failures in 15 minutes", async () => {
    // Top the manager's recent failures up to the limit, then even the correct PIN is refused.
    const existing = await prisma.auditLog.count({ where: { userId: manager.id, action: { in: ["CREDENTIAL_REVEAL_FAILED", "STEP_UP_FAILED"] } } });
    for (let i = existing; i < 5; i++) {
      await expect(revealCredential(manager, sharedId, { pinOrPassword: "999999" }, meta)).rejects.toMatchObject({ statusCode: 401 });
    }
    await expect(revealCredential(manager, sharedId, { pinOrPassword: PIN }, meta)).rejects.toMatchObject({ statusCode: 429 });
  });

  it("deletes with PIN and audits", async () => {
    await deleteCredential(admin, adminOnlyId, { pinOrPassword: PIN }, meta);
    expect(await prisma.credentialVault.findUnique({ where: { id: adminOnlyId } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: adminOnlyId, action: "CREDENTIAL_DELETED" } })).toBe(1);
  });
});
