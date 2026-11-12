import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { prisma } from "@/lib/db";
import { MEMBER_WRITE_ROLES } from "@/modules/members/service";
import { EnrollmentForm } from "./enrollment-form";

export const metadata = { title: "Member Enrollment — CMCCUL" };

export default async function NewMemberPage() {
  const user = await getSessionUser();
  if (!user || !(MEMBER_WRITE_ROLES as readonly string[]).includes(user.role)) {
    return (
      <main className="p-6">
        <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p>
      </main>
    );
  }
  const [areas, officers, churches] = await Promise.all([
    prisma.areaCenter.findMany({ where: { isActive: true }, orderBy: { areaCode: "asc" }, select: { id: true, areaCode: true, nameEn: true, nameBn: true, churchName: true } }),
    prisma.user.findMany({ where: { role: "FIELD_OFFICER", status: "ACTIVE" }, orderBy: { username: "asc" }, select: { id: true, username: true, fullNameEn: true, fullNameBn: true, assignedAreaId: true } }),
    prisma.member.findMany({ distinct: ["churchName"], select: { churchName: true }, orderBy: { churchName: "asc" } }),
  ]);
  const churchNames = Array.from(new Set([...areas.map((a) => a.churchName), ...churches.map((c) => c.churchName)])).sort();
  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6">
      <h1 className="text-xl font-semibold text-blue-900"><T k="member.enrollment" /></h1>
      <EnrollmentForm areas={areas} officers={officers} churchNames={churchNames} />
    </main>
  );
}
