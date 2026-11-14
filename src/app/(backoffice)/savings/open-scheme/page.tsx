import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { prisma } from "@/lib/db";
import { SCHEME_WRITE_ROLES } from "@/modules/savings/schemes";
import { OpenSchemeForm } from "./open-scheme-form";

export const metadata = { title: "Open DPS or CESS — CMCCUL" };

export default async function OpenSchemePage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const cess = (await searchParams).type === "cess";
  const user = await getSessionUser();
  if (!user || !(SCHEME_WRITE_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  const products = await prisma.schemeProductConfig.findMany({
    where: { isActive: true, schemeType: cess ? "CHILD_EDUCATION_SAVINGS" : "MONTHLY_SAVINGS_SCHEME" },
    orderBy: [{ tenureYears: "asc" }, { monthlyInstallment: "asc" }],
  });
  return (
    <OpenSchemeForm
      key={cess ? "cess" : "dps"}
      title={cess ? "schemes.openCessTitle" : "schemes.openDpsTitle"}
      products={products.map((p) => ({
        id: p.id, productCode: p.productCode, nameEn: p.nameEn, nameBn: p.nameBn, schemeType: p.schemeType, calculationMode: p.calculationMode,
        totalInstallments: p.totalInstallments, monthlyInstallment: p.monthlyInstallment.toFixed(2), annualInterestRate: p.annualInterestRate.toFixed(2),
        maturityBonusAmount: p.maturityBonusAmount.toFixed(2), guaranteedMaturityAmt: p.guaranteedMaturityAmt.toFixed(2),
      }))}
    />
  );
}
