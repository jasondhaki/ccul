import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { prisma } from "@/lib/db";
import { businessToday, isoDate } from "@/lib/interest-calculator";
import { YEAR_END_ROLES } from "@/modules/accounting/statements";
import { YearEndWizard } from "./wizard";

export const metadata = { title: "Year-End Closing — CMCCUL" };

export default async function YearEndClosePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!YEAR_END_ROLES.includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="finStatements.yearEnd.superAdminOnly" /></p></main>;
  }
  const s = await prisma.systemSetting.findUnique({ where: { id: "default" }, select: { closedThroughDate: true } });
  const today = businessToday();
  // Suggest the most recent 31 December that has already ended.
  const year = isoDate(today).slice(5) === "12-31" ? today.getUTCFullYear() : today.getUTCFullYear() - 1;
  return <YearEndWizard closedThrough={s?.closedThroughDate ? isoDate(s.closedThroughDate) : null} suggested={`${year}-12-31`} />;
}
