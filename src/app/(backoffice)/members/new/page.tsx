import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { enrollmentFormOptions } from "@/modules/members/queries";
import { MEMBER_WRITE_ROLES } from "@/modules/members/service";
import { EnrollmentForm } from "./enrollment-form";

export const metadata = { title: "Member Enrollment — CMCCUL" };

export default async function NewMemberPage() {
  const user = await getSessionUser();
  if (!user || !(MEMBER_WRITE_ROLES as readonly string[]).includes(user.role)) {
    return (
      <main className="p-6">
        <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p>
      </main>
    );
  }
  const { areas, officers, churchNames } = await enrollmentFormOptions();
  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6">
      <h1 className="text-xl font-semibold text-blue-900"><T k="member.enrollment" /></h1>
      <EnrollmentForm areas={areas} officers={officers} churchNames={churchNames} />
    </main>
  );
}
