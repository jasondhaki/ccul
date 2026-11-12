import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { prisma } from "@/lib/db";
import { listStaff } from "@/modules/staff/service";
import { StaffManager, type StaffRow } from "./staff-manager";

export const metadata = { title: "Staff Management — CMCCUL" };

export default async function StaffPage() {
  const user = await getSessionUser();
  if (user?.role !== "SUPER_ADMIN") {
    return (
      <main className="p-6">
        <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="staff.forbidden" /></p>
      </main>
    );
  }
  const [staff, areas] = await Promise.all([
    listStaff(),
    prisma.areaCenter.findMany({ where: { isActive: true }, orderBy: { areaCode: "asc" }, select: { id: true, areaCode: true, nameEn: true, nameBn: true } }),
  ]);
  const rows: StaffRow[] = staff.map((s) => ({
    id: s.id,
    username: s.username,
    fullNameEn: s.fullNameEn,
    fullNameBn: s.fullNameBn,
    role: s.role,
    status: s.status,
    lastLoginAt: s.lastLoginAt?.toISOString() ?? null,
    area: s.assignedArea,
    memberCount: s._count.assignedMembers,
  }));
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <h1 className="text-xl font-semibold text-blue-900"><T k="staff.title" /></h1>
      <StaffManager rows={rows} areas={areas} currentUserId={user.id} />
    </main>
  );
}
