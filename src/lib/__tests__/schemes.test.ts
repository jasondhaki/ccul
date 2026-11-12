import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { addDays, businessToday, isoDate as formatIso } from "@/lib/interest-calculator";
import { getFdrCertificate, openFdr, openFdrSchema, openTermDeposit, openTermSchema } from "@/modules/savings/schemes";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);
const pdf = () => new File([new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n")], "bc.pdf", { type: "application/pdf" });

describe.skipIf(!reachable)("opening MSS / CESS schemes and FDRs", () => {
  let user: SessionUser;
  const ids = { member: "", memberNo: `S${tag}`, mss: "", cess: "" };
  const today = businessToday();

  beforeAll(async () => {
    const u = await prisma.user.create({ data: { username: `acc_s${tag}`, passwordHash: "x", fullNameEn: "Acc", role: "ACCOUNTANT" } });
    user = { id: u.id, username: u.username, fullNameEn: "Acc", fullNameBn: null, role: "ACCOUNTANT", status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };
    const m = await prisma.member.create({
      data: {
        memberNumber: ids.memberNo, fullNameEn: "Scheme Member", fullNameBn: "সদস্য", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1985-01-01"),
        churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01711000000",
        nominees: { create: { fullName: "Nominee", relationship: "Son", address: "Dhaka", sharePercentage: "100.00" } },
      },
    });
    ids.member = m.id;
    const common = { calculationMode: "BYLAW_SLAB_LOOKUP" as const, monthlyInstallment: "500.00", annualInterestRate: "8.00", maturityBonusAmount: "500.00" };
    ids.mss = (await prisma.schemeProductConfig.create({ data: { ...common, productCode: `MSS-T${tag}`, nameEn: "MSS 5Y", nameBn: "MSS", schemeType: "MONTHLY_SAVINGS_SCHEME", tenureYears: 5, totalInstallments: 60, guaranteedMaturityAmt: "37000.00" } })).id;
    ids.cess = (await prisma.schemeProductConfig.create({ data: { ...common, productCode: `CESS-T${tag}`, nameEn: "CESS 14Y", nameBn: "CESS", schemeType: "CHILD_EDUCATION_SAVINGS", tenureYears: 14, totalInstallments: 168, guaranteedMaturityAmt: "130000.00" } })).id;
  });

  it("opens an MSS with 60 installments due on the 10th and the slab maturity amount", async () => {
    const r = await openTermDeposit(user, openTermSchema.parse({ memberId: ids.member, productConfigId: ids.mss, startDate: formatIso(today) }), null);
    expect(r.accountNumber).toBe(`MSS-${ids.memberNo}-A`);
    expect(r.expectedMaturityAmount).toBe("37000.00");
    const rows = await prisma.termInstallmentSchedule.findMany({ where: { termDepositAccountId: r.id }, orderBy: { installmentNo: "asc" } });
    expect(rows).toHaveLength(60);
    expect(rows.every((x) => x.dueDate.getUTCDate() === 10)).toBe(true);
  });

  it("enforces the CESS child age window and the mandatory document", async () => {
    const base = { memberId: ids.member, productConfigId: ids.cess, startDate: formatIso(today), childFullName: "Child" };
    const tooOld = new Date(Date.UTC(today.getUTCFullYear() - 13, 0, 1));
    const dd = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`;
    await expect(openTermDeposit(user, openTermSchema.parse({ ...base, childDateOfBirth: dd(tooOld) }), pdf())).rejects.toMatchObject({ code: "CESS_CHILD_AGE" });
    const ok = dd(addDays(today, -400));
    await expect(openTermDeposit(user, openTermSchema.parse({ ...base, childDateOfBirth: ok }), null)).rejects.toMatchObject({ code: "CESS_DOCUMENT_REQUIRED" });
    const r = await openTermDeposit(user, openTermSchema.parse({ ...base, childDateOfBirth: ok }), pdf());
    expect(r.accountNumber).toBe(`CESS-${ids.memberNo}-B`);
    const acc = await prisma.termDepositAccount.findUniqueOrThrow({ where: { id: r.id } });
    expect(acc.childAgeDaysAtEnroll).toBe(400);
    expect(acc.birthCertOrSchoolDocUrl).toMatch(/^kyc\/\d{4}\/[0-9a-f-]+\.pdf$/);
  });

  it("opens an FDR with contract maturity and an unfunded certificate", async () => {
    const r = await openFdr(user, openFdrSchema.parse({ memberId: ids.member, principalAmount: "100000", tenureMonths: 24, interestRate: "9.50", payoutMode: "AT_MATURITY", startDate: formatIso(today) }));
    expect(r.accountNumber).toBe(`FDR-${ids.memberNo}-01`);
    expect(r.maturityAmount).toBe("119000.00"); // 100000 × (1 + 0.095 × 2)
    const cert = await getFdrCertificate(user, r.id);
    expect(cert.funded).toBe(false);
    expect(cert.fdr.member.nominees).toHaveLength(1);
    await expect(openFdr(user, openFdrSchema.parse({ memberId: ids.member, principalAmount: "500", tenureMonths: 12, interestRate: "9", payoutMode: "MONTHLY", startDate: formatIso(today) }))).rejects.toMatchObject({ code: "FDR_MIN_PRINCIPAL" });
  });
});
