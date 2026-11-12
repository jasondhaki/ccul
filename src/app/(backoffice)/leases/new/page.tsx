import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { LEASE_APPLY_ROLES } from "@/modules/leases/service";
import { LeaseForm } from "./lease-form";

export const metadata = { title: "New Lease — CMCCUL" };

export default async function NewLeasePage() {
  const user = await getSessionUser();
  if (!user || !(LEASE_APPLY_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  return <LeaseForm />;
}
