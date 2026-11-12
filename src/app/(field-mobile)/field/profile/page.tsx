import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { prisma } from "@/lib/db";
import { businessToday } from "@/lib/interest-calculator";
import { buildMemberScopeWhere } from "@/lib/rbac";
import { ProfileMoney } from "./profile-money";

export const metadata = { title: "Profile — CMCCUL" };

export default async function FieldProfilePage() {
  const user = await getSessionUser();
  if (!user) return null; // layout redirects
  const [area, members, today] = await Promise.all([
    user.assignedAreaId ? prisma.areaCenter.findUnique({ where: { id: user.assignedAreaId }, select: { nameEn: true, nameBn: true } }) : null,
    prisma.member.count({ where: { AND: [buildMemberScopeWhere(user), { status: { notIn: ["CLOSED", "DECEASED"] } }] } }),
    prisma.collectionBatchItem.aggregate({ where: { batch: { officerId: user.id, collectionDate: businessToday() } }, _sum: { totalAmount: true } }),
  ]);
  const row = "flex min-h-12 items-center justify-between border-b px-1";
  return (
    <main className="space-y-1 p-3">
      <h1 className="mb-2 text-lg font-semibold">
        <T k="fieldNav.profile" />
      </h1>
      <div className={row}>
        <span className="text-gray-600">{user.fullNameEn}</span>
        <span>{user.fullNameBn}</span>
      </div>
      <div className={row}>
        <span className="text-gray-600">
          <T k="field.area" />
        </span>
        <span>{area ? `${area.nameEn} / ${area.nameBn}` : "—"}</span>
      </div>
      <div className={row}>
        <span className="text-gray-600">
          <T k="field.membersInScope" />
        </span>
        <span>{members}</span>
      </div>
      <div className={row}>
        <span className="text-gray-600">
          <T k="field.todayCollected" />
        </span>
        <ProfileMoney amount={(today._sum.totalAmount ?? 0).toString()} />
      </div>
    </main>
  );
}
