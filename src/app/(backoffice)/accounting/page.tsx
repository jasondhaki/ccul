import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { HttpError } from "@/lib/rbac";
import { loadStatement, STATEMENT_ROLES, YEAR_END_ROLES } from "@/modules/accounting/statements";
import { getPrintOrg } from "@/modules/collections/queries";
import { Statements } from "./statements";

export const metadata = { title: "Financial Statements — CMCCUL" };

export default async function AccountingPage({ searchParams }: { searchParams: Promise<{ statement?: string; from?: string; to?: string; accounts?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!STATEMENT_ROLES.includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  const q = await searchParams;
  let statement;
  try {
    statement = await loadStatement(q.statement ?? "trial-balance", q.from, q.to, q.accounts);
  } catch (err) {
    if (!(err instanceof HttpError) || err.statusCode !== 400) throw err;
    statement = await loadStatement("trial-balance");
  }
  return <Statements statement={JSON.parse(JSON.stringify(statement))} org={await getPrintOrg()} canClose={YEAR_END_ROLES.includes(user.role)} />;
}
