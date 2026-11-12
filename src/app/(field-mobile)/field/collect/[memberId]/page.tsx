import { notFound } from "next/navigation";
import { getSessionUser } from "@/auth";
import { HttpError } from "@/lib/rbac";
import { getPrintOrg, getTerminalContext } from "@/modules/collections/queries";
import { CollectSheet } from "./collect-sheet";

export const metadata = { title: "Quick Kisti Collection — CMCCUL" };

export default async function CollectPage({ params }: { params: Promise<{ memberId: string }> }) {
  const user = await getSessionUser();
  if (!user) return null; // layout redirects
  const { memberId } = await params;
  // Scope isolation: getTerminalContext applies buildMemberScopeWhere, so out-of-area members 404.
  const ctx = await getTerminalContext(user, { memberId: memberId.slice(0, 64) }).catch((err: unknown) => {
    if (err instanceof HttpError && err.statusCode === 404) notFound();
    throw err;
  });
  return <CollectSheet ctx={ctx} org={await getPrintOrg()} officer={{ nameEn: user.fullNameEn, nameBn: user.fullNameBn }} />;
}
