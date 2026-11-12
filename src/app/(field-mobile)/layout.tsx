import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSessionUser } from "@/auth";
import { StaffBar } from "@/components/staff-bar";
import { FieldNav } from "./field-nav";

export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role !== "FIELD_OFFICER") redirect("/");
  return (
    <div className="mx-auto min-h-screen max-w-md pb-20 print:pb-0">
      <StaffBar user={user} />
      {children}
      <Suspense>
        <FieldNav />
      </Suspense>
    </div>
  );
}
