import type { ContractLifecycleStatus } from "@prisma/client";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { LOAN_APPLY_ROLES, listLoans } from "@/modules/loans/service";
import type { Jsonify } from "@/types/json";
import { LoanList, type LoanTab } from "./loan-list";

export const metadata = { title: "Loans — CMCCUL" };

const TAB_STATUS: Record<LoanTab, ContractLifecycleStatus[]> = {
  pending: ["PENDING_APPROVAL"],
  approved: ["APPROVED"],
  active: ["ACTIVE", "RESTRUCTURED"],
  overdue: ["OVERDUE", "DEFAULTER"],
  closed: ["SETTLED", "REJECTED"],
};

export default async function LoansPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const raw = (await searchParams).tab;
  const tab: LoanTab = raw && raw in TAB_STATUS ? (raw as LoanTab) : "active";
  const loans = await listLoans(user, TAB_STATUS[tab]);
  return (
    <LoanList
      tab={tab}
      loans={JSON.parse(JSON.stringify(loans)) as Jsonify<typeof loans>}
      canApply={(LOAN_APPLY_ROLES as readonly string[]).includes(user.role)}
    />
  );
}
