import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { prisma } from "@/lib/db";
import { SCHEME_WRITE_ROLES } from "@/modules/savings/schemes";
import { OpenSchemeForm } from "./open-scheme-form";

export const metadata = { title: "Open MSS / CESS — CMCCUL" };

export default async function OpenSchemePage() {
  const user = await getSessionUser();
  if (!user || !(SCHEME_WRITE_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  const products = await prisma.schemeProductConfig.findMany({
    where: { isActive: true },
    orderBy: [{ schemeType: "asc" }, { tenureYears: "asc" }, { monthlyInstallment: "asc" }],
  });
  return (
    <OpenSchemeForm
      products={products.map((p) => ({
        id: p.id, productCode: p.productCode, nameEn: p.nameEn, nameBn: p.nameBn, schemeType: p.schemeType, calculationMode: p.calculationMode,
        totalInstallments: p.totalInstallments, monthlyInstallment: p.monthlyInstallment.toFixed(2), annualInterestRate: p.annualInterestRate.toFixed(2),
        maturityBonusAmount: p.maturityBonusAmount.toFixed(2), guaranteedMaturityAmt: p.guaranteedMaturityAmt.toFixed(2),
      }))}
    />
  );
}
