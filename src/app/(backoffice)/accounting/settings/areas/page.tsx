import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { prisma } from "@/lib/db";
import { listAreas } from "@/modules/areas/service";
import { AreaManager } from "./area-manager";

export const metadata = { title: "Parishes & Areas — CMCCUL" };

export default async function AreasPage() {
  const user = await getSessionUser();
  const canEdit = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";
  const [areas, unassigned] = await Promise.all([
    listAreas(),
    prisma.user.findMany({
      where: { role: "FIELD_OFFICER", status: "ACTIVE", assignedAreaId: null },
      select: { id: true, username: true, fullNameEn: true, fullNameBn: true },
      orderBy: { username: "asc" },
    }),
  ]);
  return (
    <main className="mx-auto max-w-6xl space-y-5 p-6">
      <h1 className="text-xl font-semibold text-blue-900"><T k="areas.title" /></h1>
      <AreaManager areas={areas} unassigned={unassigned} canEdit={canEdit} />
    </main>
  );
}
