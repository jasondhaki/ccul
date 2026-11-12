import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { businessToday } from "@/lib/interest-calculator";
import { INTEREST_POST_ROLES, INTEREST_PREVIEW_ROLES } from "@/modules/savings/interest";
import { InterestRunner } from "./interest-runner";

export const metadata = { title: "Bi-Annual Savings Interest — CMCCUL" };

export default async function BiannualInterestPage() {
  const user = await getSessionUser();
  if (!user || !(INTEREST_PREVIEW_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  const today = businessToday();
  // Default to the most recent half-year that has ended.
  const month = today.getUTCMonth() + 1;
  const year = today.getUTCFullYear();
  const initial = month <= 6 ? { year: year - 1, period: "JUL_DEC" as const } : { year, period: "JAN_JUN" as const };
  return <InterestRunner initial={initial} canPost={(INTEREST_POST_ROLES as readonly string[]).includes(user.role)} currentYear={year} />;
}
