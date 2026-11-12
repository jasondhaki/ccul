import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { LEASE_APPLY_ROLES, listLeases } from "@/modules/leases/service";
import type { Jsonify } from "@/types/json";
import { LeaseList } from "./lease-list";

export const metadata = { title: "Asset Leases — CMCCUL" };

export default async function LeasesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const leases = await listLeases(user);
  return <LeaseList leases={JSON.parse(JSON.stringify(leases)) as Jsonify<typeof leases>} canApply={(LEASE_APPLY_ROLES as readonly string[]).includes(user.role)} />;
}
