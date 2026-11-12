import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { getMemberProfile, getPassbook, lookupMembers, searchMembers } from "@/modules/members/queries";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-6);

describe.skipIf(!reachable)("member directory, lookup, profile & passbook", () => {
  const ids: { users: string[]; members: string[]; areas: string[] } = { users: [], members: [], areas: [] };
  let teller: SessionUser;
  let fo: SessionUser;
  let inArea = "";
  let outside = "";

  const session = (u: { id: string; username: string; role: SessionUser["role"]; assignedAreaId?: string | null }): SessionUser => ({
    id: u.id, username: u.username, fullNameEn: u.username, fullNameBn: null, role: u.role, status: "ACTIVE", assignedAreaId: u.assignedAreaId ?? null, preferredLanguage: "en", tokenVersion: 1,
  });

  beforeAll(async () => {
    const area = await prisma.areaCenter.create({ data: { areaCode: `Q-${tag}`, nameEn: "Q", nameBn: "কিউ", churchName: "Q Church" } });
    ids.areas.push(area.id);
    const t = await prisma.user.create({ data: { username: `t_q${tag}`, passwordHash: "x", fullNameEn: "T", role: "TELLER" } });
    const f = await prisma.user.create({ data: { username: `f_q${tag}`, passwordHash: "x", fullNameEn: "F", role: "FIELD_OFFICER", assignedAreaId: area.id } });
    ids.users.push(t.id, f.id);
    teller = session({ ...t, role: "TELLER" });
    fo = session({ ...f, role: "FIELD_OFFICER", assignedAreaId: area.id });

    const mk = (n: string, nameEn: string, nameBn: string, mobile: string, areaId: string | null) =>
      prisma.member.create({
        data: {
          memberNumber: n, passbookNumber: `PBQ-${n}`, fullNameEn: nameEn, fullNameBn: nameBn, fatherOrHusbandName: "F", motherName: "M",
          dateOfBirth: new Date("1980-01-01"), churchName: "Q Church", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: mobile, areaId,
          shareAccount: { create: { accountNumber: `SH-${n}` } },
          nominees: { create: { fullName: "N", relationship: "Son", address: "Dhaka", sharePercentage: "100.00" } },
        },
      });
    const a = await mk(`Q${tag}1`, "Bernard Quasar", "বার্নার্ড কোয়াসার", `0191${tag}1`.slice(0, 11), area.id);
    const b = await mk(`Q${tag}2`, "Cecilia Quasar", "সিসিলিয়া কোয়াসার", `0181${tag}2`.slice(0, 11), null);
    inArea = a.id;
    outside = b.id;
    ids.members.push(a.id, b.id);

    // Two passbook rows, inserted out of chronological order.
    const share = await prisma.shareAccount.findUniqueOrThrow({ where: { memberId: a.id } });
    const row = (voucherNo: string, createdAt: string, credit: string, balanceAfter: string) => ({
      voucherNo, transactionType: "SHARE_DEPOSIT" as const, memberId: a.id, referenceAccountType: "SHARE", referenceAccountId: share.id, referenceAccountNo: share.accountNumber,
      rowCode: "01", creditAmount: credit, balanceAfter, collectedOrPreparedBy: t.id, createdAt: new Date(createdAt),
    });
    await prisma.subLedgerTransaction.createMany({ data: [row(`R2-${tag}`, "2026-03-10T05:00:00Z", "200.00", "300.00"), row(`R1-${tag}`, "2026-02-10T05:00:00Z", "100.00", "100.00")] });
  });

  afterAll(async () => {
    // SubLedgerTransaction blocks DELETE via trigger; disable it briefly to clean the isolated *_test database.
    await prisma.$executeRawUnsafe(`ALTER TABLE "SubLedgerTransaction" DISABLE TRIGGER ALL`);
    try {
      await prisma.subLedgerTransaction.deleteMany({ where: { memberId: { in: ids.members } } });
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "SubLedgerTransaction" ENABLE TRIGGER ALL`);
    }
    await prisma.member.deleteMany({ where: { id: { in: ids.members } } });
    await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
    await prisma.areaCenter.deleteMany({ where: { id: { in: ids.areas } } });
  });

  it("finds members by number, name (EN/BN), mobile (Bengali digits), passbook and account no", async () => {
    const hit = async (q: string) => (await searchMembers(teller, { q })).rows.map((r) => r.id);
    expect(await hit(`q${tag}1`)).toEqual([inArea]);
    expect((await hit("quasar")).sort()).toEqual([inArea, outside].sort());
    expect(await hit("সিসিলিয়া")).toEqual([outside]);
    const mobile = (await prisma.member.findUniqueOrThrow({ where: { id: outside } })).mobileNumber;
    expect(await hit(mobile.replace(/\d/g, (c) => "০১২৩৪৫৬৭৮৯"[Number(c)]!))).toContain(outside);
    expect(await hit(`PBQ-Q${tag}2`)).toEqual([outside]);
    expect(await hit(`SH-Q${tag}1`)).toEqual([inArea]);
  });

  it("puts the exact member number first in Ctrl+K lookup", async () => {
    const hits = await lookupMembers(teller, `Q${tag}2`);
    expect(hits[0]?.id).toBe(outside);
    expect(await lookupMembers(teller, "   ")).toEqual([]);
  });

  it("scopes field officers to their area in search, profile and passbook", async () => {
    expect((await searchMembers(fo, { q: "quasar" })).rows.map((r) => r.id)).toEqual([inArea]);
    expect((await getMemberProfile(fo, inArea)).id).toBe(inArea);
    await expect(getMemberProfile(fo, outside)).rejects.toMatchObject({ statusCode: 404 });
    await expect(getPassbook(fo, outside)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("returns the passbook chronologically with optional account and date filters", async () => {
    const rows = await getPassbook(teller, inArea);
    expect(rows.map((r) => r.voucherNo)).toEqual([`R1-${tag}`, `R2-${tag}`]);
    expect(rows.map((r) => r.balanceAfter)).toEqual(["100.00", "300.00"]);
    expect((await getPassbook(teller, inArea, { from: new Date("2026-03-01T00:00:00Z") })).map((r) => r.voucherNo)).toEqual([`R2-${tag}`]);
    expect((await getPassbook(teller, inArea, { to: new Date("2026-02-10T00:00:00Z") })).map((r) => r.voucherNo)).toEqual([`R1-${tag}`]);
    expect(await getPassbook(teller, inArea, { accountNo: "GS-none" })).toEqual([]);
  });
});
