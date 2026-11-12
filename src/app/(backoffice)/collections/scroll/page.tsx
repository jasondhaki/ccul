import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { businessToday, toDateOnly } from "@/lib/interest-calculator";
import { getDailyScroll } from "@/modules/collections/queries";
import { ScrollView } from "./scroll-view";

export const metadata = { title: "Daily Cash Scroll — CMCCUL" };
const SCROLL_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "TELLER", "AUDITOR"];

export default async function ScrollPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!SCROLL_ROLES.includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  const { date } = await searchParams;
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? toDateOnly(date) : businessToday();
  return <ScrollView scroll={await getDailyScroll(user, day)} />;
}
