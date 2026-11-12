import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { StaffBar } from "@/components/staff-bar";

export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role !== "FIELD_OFFICER") redirect("/");
  return (
    <div className="mx-auto min-h-screen max-w-md">
      <StaffBar user={user} />
      {children}
    </div>
  );
}
