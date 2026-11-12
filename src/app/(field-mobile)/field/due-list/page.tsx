import { getSessionUser } from "@/auth";
import { getFieldDueList } from "@/modules/collections/field";
import { DueList } from "./due-list";

export const metadata = { title: "Today's Due List — CMCCUL" };

export default async function DueListPage({ searchParams }: { searchParams: Promise<{ search?: string }> }) {
  const user = await getSessionUser();
  if (!user) return null; // layout redirects
  const [rows, { search }] = await Promise.all([getFieldDueList(user), searchParams]);
  return <DueList rows={rows} searchMode={search === "1"} />;
}
