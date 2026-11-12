import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { LOAN_APPLY_ROLES } from "@/modules/loans/service";
import { LoanApplyForm } from "./loan-apply-form";

export const metadata = { title: "Loan Application — CMCCUL" };

export default async function LoanApplyPage() {
  const user = await getSessionUser();
  if (!user || !(LOAN_APPLY_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  return <LoanApplyForm />;
}
