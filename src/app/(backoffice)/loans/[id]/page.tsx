import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { HttpError } from "@/lib/rbac";
import { getLoan, LOAN_APPROVE_ROLES } from "@/modules/loans/service";
import type { Jsonify } from "@/types/json";
import { LoanDetail } from "./loan-detail";

export const metadata = { title: "Loan Details — CMCCUL" };

export default async function LoanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  let loan;
  try {
    loan = await getLoan(user, (await params).id);
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 404) notFound();
    throw err;
  }
  return <LoanDetail loan={JSON.parse(JSON.stringify(loan)) as Jsonify<typeof loan>} canDecide={(LOAN_APPROVE_ROLES as readonly string[]).includes(user.role)} />;
}
