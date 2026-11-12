import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { prisma } from "@/lib/db";
import { buildMemberScopeWhere } from "@/lib/rbac";
import { IdCard } from "./id-card";

export const metadata = { title: "Member ID Card — CMCCUL" };

export default async function IdCardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const [member, org] = await Promise.all([
    prisma.member.findFirst({
      where: { AND: [{ id }, buildMemberScopeWhere(user)] },
      select: {
        memberNumber: true,
        fullNameEn: true,
        fullNameBn: true,
        churchName: true,
        bloodGroup: true,
        photoUrl: true,
        signatureUrl: true,
        presentAddress: true,
        mobileNumber: true,
        secondaryPhone: true,
        admissionDate: true,
        nominees: { where: { phone: { not: null } }, orderBy: { sharePercentage: "desc" }, take: 1, select: { phone: true, fullName: true } },
      },
    }),
    prisma.systemSetting.findUnique({ where: { id: "default" }, select: { orgNameEn: true, orgNameBn: true, addressEn: true, addressBn: true, phone: true, regNo: true } }),
  ]);
  if (!member) notFound();
  const emergency = member.secondaryPhone ?? member.nominees[0]?.phone ?? member.mobileNumber;
  return (
    <IdCard
      member={{ ...member, admissionDate: member.admissionDate.toISOString(), emergencyPhone: emergency }}
      org={{
        nameEn: org?.orgNameEn ?? "Christian Mitobayee Co-operative Credit Union Ltd.",
        nameBn: org?.orgNameBn ?? "খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ",
        addressEn: org?.addressEn ?? "",
        addressBn: org?.addressBn ?? "",
        phone: org?.phone ?? "01731402777",
        regNo: org?.regNo ?? "164/2001",
      }}
    />
  );
}
