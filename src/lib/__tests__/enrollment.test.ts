import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { deleteUploads, readUpload, saveUpload, sniffType } from "@/lib/storage";
import { memberEnrollmentSchema, mobileSchema, nidSchema, nomineesSchema } from "@/lib/validations/kyc";
import { enrollMember, findFileOwnerMemberId } from "@/modules/members/service";
import type { SessionUser } from "@/types/auth";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const nominee = (pct: string, extra: Record<string, string> = {}) => ({ fullName: "Mary Gomes", relationship: "Spouse", address: "Dhaka", sharePercentage: pct, ...extra });
const msg = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues.map((i) => i.message);

describe("KYC validators", () => {
  it("accepts Bangladesh mobiles (incl. Bengali digits) and rejects others", () => {
    expect(mobileSchema.parse("01712345678")).toBe("01712345678");
    expect(mobileSchema.parse("০১৭১২৩৪৫৬৭৮")).toBe("01712345678");
    expect(mobileSchema.parse("017-1234-5678")).toBe("01712345678");
    for (const bad of ["01212345678", "0171234567", "+8801712345678", "1712345678"]) expect(mobileSchema.safeParse(bad).success).toBe(false);
  });

  it("accepts only 10, 13 or 17 digit NID / birth certificate numbers", () => {
    for (const ok of ["1234567890", "1234567890123", "19901234567890123"]) expect(nidSchema.parse(ok)).toBe(ok);
    for (const bad of ["123456789", "12345678901", "123456789012345678", "12345abcde"]) expect(nidSchema.safeParse(bad).success).toBe(false);
  });

  it("requires 1–3 nominees whose shares sum to exactly 100.00", () => {
    expect(nomineesSchema.safeParse([nominee("100")]).success).toBe(true);
    expect(nomineesSchema.safeParse([nominee("33.33"), nominee("33.33"), nominee("33.34")]).success).toBe(true);
    expect(msg(nomineesSchema.safeParse([nominee("33.33"), nominee("33.33"), nominee("33.33")]))).toContain("validation.nomineeShareExact");
    expect(msg(nomineesSchema.safeParse([]))).toContain("validation.nomineeCount");
    expect(msg(nomineesSchema.safeParse([nominee("25"), nominee("25"), nominee("25"), nominee("25")]))).toContain("validation.nomineeCount");
    expect(nomineesSchema.safeParse([nominee("৫০"), nominee("50.00")]).success).toBe(true);
    expect(msg(nomineesSchema.safeParse([nominee("100.001")]))).toContain("validation.invalidPercent");
    expect(msg(nomineesSchema.safeParse([nominee("100", { phone: "123" })]))).toContain("validation.invalidMobile");
  });

  it("parses DD-MM-YYYY dates and rejects impossible ones", () => {
    const base = { fullNameEn: "A", fullNameBn: "আ", fatherOrHusbandName: "F", motherName: "M", gender: "MALE", churchName: "C", presentAddress: "P", permanentAddress: "P", mobileNumber: "01712345678", nidOrBirthCertNo: "1234567890", nominees: [nominee("100")] };
    const ok = memberEnrollmentSchema.parse({ ...base, dateOfBirth: "১৫-০৮-১৯৮৫" });
    expect(ok.dateOfBirth.toISOString().slice(0, 10)).toBe("1985-08-15");
    expect(ok.nationality).toBe("Bangladeshi");
    expect(msg(memberEnrollmentSchema.safeParse({ ...base, dateOfBirth: "31-02-1985" }))).toContain("validation.invalidDate");
    expect(msg(memberEnrollmentSchema.safeParse({ ...base, dateOfBirth: "1985-08-15" }))).toContain("validation.invalidDate");
  });
});

describe("private storage", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmccul-up-"));
  const saved = process.env.LOCAL_UPLOAD_DIR;
  beforeAll(() => {
    process.env.LOCAL_UPLOAD_DIR = tmp;
  });
  afterAll(() => {
    process.env.LOCAL_UPLOAD_DIR = saved;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("detects real file types from magic bytes", () => {
    expect(sniffType(PNG)).toBe("image/png");
    expect(sniffType(JPEG)).toBe("image/jpeg");
    expect(sniffType(new TextEncoder().encode("%PDF-1.4"))).toBe("application/pdf");
    expect(sniffType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
  });

  it("stores under category/year/uuid, enforces type and size, and blocks traversal", async () => {
    const key = await saveUpload("members/photos", "image", new Blob([PNG], { type: "image/jpeg" }), new Date("2026-11-12"));
    expect(key).toMatch(/^members\/photos\/2026\/[0-9a-f-]{36}\.png$/);
    expect(new Uint8Array(await readUpload(key))).toEqual(PNG);

    await expect(saveUpload("members/photos", "image", new Blob([new TextEncoder().encode("%PDF-1.4")]))).rejects.toMatchObject({ statusCode: 415 });
    await expect(saveUpload("members/photos", "image", new Blob([JPEG, new Uint8Array(2 * 1024 * 1024)]))).rejects.toMatchObject({ statusCode: 413 });
    for (const bad of ["../.env", "members/photos/2026/../../../.env", "/etc/passwd", "members/photos/2026/x.png"]) {
      await expect(readUpload(bad)).rejects.toMatchObject({ statusCode: 404 });
    }
    await deleteUploads([key]);
    await expect(readUpload(key)).rejects.toMatchObject({ statusCode: 404 });
  });
});

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe.skipIf(!reachable)("member enrollment", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmccul-enr-"));
  const savedDir = process.env.LOCAL_UPLOAD_DIR;
  let actor: SessionUser;
  const memberIds: string[] = [];
  const input = (overrides: Record<string, unknown> = {}) => ({
    passbookNumber: `PB-T${tag}`,
    fullNameEn: "Rosaline Test",
    fullNameBn: "রোজালিন টেস্ট",
    fatherOrHusbandName: "Peter Test",
    motherName: "Anna Test",
    dateOfBirth: "15-08-1985",
    gender: "FEMALE",
    churchName: "Tejgaon Catholic Church",
    presentAddress: "70-D/1 Indira Road, Dhaka",
    permanentAddress: "Tejgaon, Dhaka",
    mobileNumber: "01712345678",
    nidOrBirthCertNo: "1234567890123",
    nominees: [nominee("60"), nominee("40", { fullName: "John Test", relationship: "Son" })],
    ...overrides,
  });

  beforeAll(async () => {
    process.env.LOCAL_UPLOAD_DIR = tmp;
    const u = await prisma.user.create({ data: { username: `acct_${tag}`, passwordHash: "x", fullNameEn: "Acct", role: "ACCOUNTANT" } });
    actor = { id: u.id, username: u.username, fullNameEn: "Acct", fullNameBn: null, role: "ACCOUNTANT", status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };
  });

  afterAll(async () => {
    process.env.LOCAL_UPLOAD_DIR = savedDir;
    fs.rmSync(tmp, { recursive: true, force: true });
    await prisma.savingsAccount.deleteMany({ where: { memberId: { in: memberIds } } });
    await prisma.member.deleteMany({ where: { id: { in: memberIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: actor.id } });
    await prisma.user.delete({ where: { id: actor.id } });
  });

  it("creates member, nominees, SH-/GS- accounts and audit in one transaction", async () => {
    const result = await enrollMember(actor, input(), { photo: new Blob([JPEG]), signature: new Blob([PNG]) }, { ipAddress: null, userAgent: null });
    memberIds.push(result.id);
    expect(result.memberNumber).toMatch(/^\d+$/);
    expect(result.shareAccountNumber).toBe(`SH-${result.memberNumber}`);
    expect(result.savingsAccountNumber).toBe(`GS-${result.memberNumber}`);

    const m = await prisma.member.findUniqueOrThrow({ where: { id: result.id }, include: { nominees: true, shareAccount: true, savingsAccounts: true } });
    expect(m.nominees.map((n) => n.sharePercentage.toFixed(2)).sort()).toEqual(["40.00", "60.00"]);
    expect(m.shareAccount?.totalBalance.toFixed(2)).toBe("0.00");
    expect(m.savingsAccounts[0]?.interestRate.toFixed(2)).toBe("6.00");
    expect(m.dateOfBirth.toISOString().slice(0, 10)).toBe("1985-08-15");
    expect(m.photoUrl).toMatch(/^members\/photos\/\d{4}\/.+\.jpg$/);
    expect(m.signatureUrl).toMatch(/^members\/signatures\/\d{4}\/.+\.png$/);
    expect(await findFileOwnerMemberId(m.photoUrl!)).toBe(m.id);
    expect(await prisma.auditLog.count({ where: { entityId: m.id, action: "CREATE_MEMBER" } })).toBe(1);
  });

  it("assigns the next numeric member number and honours an explicit legacy number", async () => {
    const a = await enrollMember(actor, input({ passbookNumber: "" }), {}, { ipAddress: null, userAgent: null });
    memberIds.push(a.id);
    const b = await enrollMember(actor, input({ passbookNumber: "", memberNumber: `m-${tag}` }), {}, { ipAddress: null, userAgent: null });
    memberIds.push(b.id);
    expect(Number(a.memberNumber)).toBeGreaterThan(Number((await prisma.member.findUniqueOrThrow({ where: { id: memberIds[0]! } })).memberNumber));
    expect(b.memberNumber).toBe(`M-${tag}`);
  });

  it("rejects duplicates and leaves no orphaned upload files behind", async () => {
    const before = fs.existsSync(path.join(tmp, "members")) ? fs.readdirSync(path.join(tmp, "members/photos"), { recursive: true }).length : 0;
    await expect(
      enrollMember(actor, input({ memberNumber: `m-${tag}`, passbookNumber: "" }), { photo: new Blob([JPEG]) }, { ipAddress: null, userAgent: null }),
    ).rejects.toMatchObject({ statusCode: 409 });
    const after = fs.readdirSync(path.join(tmp, "members/photos"), { recursive: true }).length;
    expect(after).toBe(before);
    await expect(enrollMember(actor, input({ nominees: [nominee("90")] }), {}, { ipAddress: null, userAgent: null })).rejects.toThrow();
  });
});
