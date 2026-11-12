import { redirect } from "next/navigation";
import type { MemberStatus } from "@prisma/client";
import { getSessionUser } from "@/auth";
import { prisma } from "@/lib/db";
import { memberBalances, searchMembers } from "@/modules/members/queries";
import { MEMBER_WRITE_ROLES } from "@/modules/members/service";
import { MemberDirectory } from "./member-directory";

export const metadata = { title: "Member Directory — CMCCUL" };

const STATUSES: MemberStatus[] = ["ACTIVE", "INACTIVE", "SUSPENDED", "BLACKLISTED", "CLOSED", "DECEASED"];
const PAGE_SIZE = 50;

export default async function MembersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const page = Math.max(1, Number(sp.page) || 1);
  const [{ rows, total }, areas] = await Promise.all([
    searchMembers(user, { q: sp.q ?? "", status, areaId: sp.areaId || undefined, page, pageSize: PAGE_SIZE }),
    prisma.areaCenter.findMany({ orderBy: { areaCode: "asc" }, select: { id: true, areaCode: true } }),
  ]);
  const balances = await memberBalances(rows.map((r) => r.id));
  return (
    <main className="mx-auto max-w-7xl space-y-4 p-6">
      <MemberDirectory
        rows={rows}
        balances={balances}
        total={total}
        page={page}
        pageSize={PAGE_SIZE}
        filters={{ q: sp.q ?? "", status: status ?? "", areaId: sp.areaId ?? "" }}
        areas={areas}
        statuses={STATUSES}
        canEnroll={(MEMBER_WRITE_ROLES as readonly string[]).includes(user.role)}
      />
    </main>
  );
}
