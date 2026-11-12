import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { BackofficeNav } from "@/components/backoffice-nav";
import { StaffBar } from "@/components/staff-bar";

export default async function BackofficeLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role === "FIELD_OFFICER") redirect("/field");
  return (
    <>
      <StaffBar user={user} search />
      <BackofficeNav role={user.role} />
      {children}
    </>
  );
}
