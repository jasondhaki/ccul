import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { getPrintOrg } from "@/modules/collections/queries";
import { RECEIPT_ROLES } from "@/modules/collections/service";
import { ReceiptTerminal } from "./receipt-terminal";

export const metadata = { title: "Daily Collection Receipt — CMCCUL" };

export default async function NewReceiptPage({ searchParams }: { searchParams: Promise<{ member?: string }> }) {
  const user = await getSessionUser();
  if (!user || !(RECEIPT_ROLES as readonly string[]).includes(user.role)) {
    return (
      <main className="p-6">
        <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p>
      </main>
    );
  }
  const { member } = await searchParams;
  const org = await getPrintOrg();
  return <ReceiptTerminal org={org} initialMemberNo={member?.slice(0, 40) ?? ""} />;
}
