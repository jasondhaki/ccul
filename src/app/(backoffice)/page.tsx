import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { businessToday, toDateOnly } from "@/lib/interest-calculator";
import { ALERT_SMS_ROLES, DASHBOARD_ROLES, getDashboardAnalytics, HORIZONS, type Horizon } from "@/modules/dashboard/service";
import { Dashboard } from "./dashboard";

export const metadata = { title: "Executive Dashboard — CMCCUL" };

export default async function Home({ searchParams }: { searchParams: Promise<{ range?: string; date?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!DASHBOARD_ROLES.includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  const { range, date } = await searchParams;
  const horizon: Horizon = (HORIZONS as readonly string[]).includes(range ?? "") ? (range as Horizon) : "daily";
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? toDateOnly(date) : businessToday();
  return <Dashboard data={await getDashboardAnalytics(horizon, day)} canSms={ALERT_SMS_ROLES.includes(user.role)} />;
}
