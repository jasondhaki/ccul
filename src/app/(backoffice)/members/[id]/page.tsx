import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/rbac";
import { getMemberProfile, maxWithdrawableFor, savingsHalfYearTracker } from "@/modules/members/queries";
import { MEMBER_DELETE_ROLES, MEMBER_WRITE_ROLES } from "@/modules/members/service";
import type { Jsonify } from "@/types/json";
import { ProfileView } from "./profile-view";

export const metadata = { title: "Member 360° Profile — CMCCUL" };

export default async function MemberProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { id } = await params;
  let member;
  try {
    member = await getMemberProfile(user, id);
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 404) notFound();
    throw err;
  }
  const [settings, trackers] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { id: "default" }, select: { shareUnitValue: true } }),
    Promise.all(member.savingsAccounts.map(async (s) => [s.id, await savingsHalfYearTracker(s.id, s.interestRate)] as const)),
  ]);
  const maxWithdrawable = Object.fromEntries(member.savingsAccounts.map((s) => [s.id, maxWithdrawableFor(s)]));

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-6">
      <ProfileView
        member={JSON.parse(JSON.stringify(member)) as Jsonify<typeof member>}
        trackers={Object.fromEntries(trackers)}
        maxWithdrawable={maxWithdrawable}
        shareUnitValue={settings?.shareUnitValue.toFixed(2) ?? "100.00"}
        canEdit={(MEMBER_WRITE_ROLES as readonly string[]).includes(user.role)}
        canDelete={(MEMBER_DELETE_ROLES as readonly string[]).includes(user.role)}
      />
    </main>
  );
}
