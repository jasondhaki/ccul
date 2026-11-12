import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { businessToday, isoDate } from "@/lib/interest-calculator";
import { EXPORT_ROLES } from "@/modules/exports/service";
import { SettingsHub } from "./settings-hub";

export const metadata = { title: "Settings, Backups & Exports — CMCCUL" };

export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!EXPORT_ROLES.includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  return <SettingsHub canBackup={user.role === "SUPER_ADMIN"} defaultMonth={isoDate(businessToday()).slice(0, 7)} />;
}
