import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { HttpError } from "@/lib/rbac";
import { getLease, LEASE_APPROVE_ROLES } from "@/modules/leases/service";
import type { Jsonify } from "@/types/json";
import { LeaseDetail } from "./lease-detail";

export const metadata = { title: "Lease Details — CMCCUL" };

export default async function LeasePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  let lease;
  try {
    lease = await getLease(user, (await params).id);
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 404) notFound();
    throw err;
  }
  return <LeaseDetail lease={JSON.parse(JSON.stringify(lease)) as Jsonify<typeof lease>} canDecide={(LEASE_APPROVE_ROLES as readonly string[]).includes(user.role)} />;
}
