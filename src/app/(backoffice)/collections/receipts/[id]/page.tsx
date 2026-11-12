import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { HttpError } from "@/lib/rbac";
import { getPrintOrg } from "@/modules/collections/queries";
import { getReceipt, REVERSAL_ROLES } from "@/modules/collections/service";
import type { Jsonify } from "@/types/json";
import { ReceiptView } from "./receipt-view";

export const metadata = { title: "Collection Receipt — CMCCUL" };

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ print?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  let receipt;
  try {
    receipt = await getReceipt(user, (await params).id);
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 404) notFound();
    throw err;
  }
  const org = await getPrintOrg();
  return (
    <ReceiptView
      receipt={JSON.parse(JSON.stringify(receipt)) as Jsonify<typeof receipt>}
      org={org}
      autoPrint={(await searchParams).print === "1"}
      canReverse={(REVERSAL_ROLES as readonly string[]).includes(user.role) && receipt.status === "POSTED"}
    />
  );
}
