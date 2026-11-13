import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { formatDateBd } from "@/lib/formatters";
import { getPrintOrg } from "@/modules/collections/queries";
import { getReceipt, RECEIPT_ROLES, REVERSAL_ROLES } from "@/modules/collections/service";
import { ReceiptTerminal, type ReceiptCorrection } from "./receipt-terminal";

export const metadata = { title: "Daily Collection Receipt — CMCCUL" };

const Forbidden = () => (
  <main className="p-6">
    <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p>
  </main>
);

export default async function NewReceiptPage({ searchParams }: { searchParams: Promise<{ member?: string; correct?: string }> }) {
  const user = await getSessionUser();
  if (!user || !(RECEIPT_ROLES as readonly string[]).includes(user.role)) return <Forbidden />;
  const { member, correct } = await searchParams;

  // ?correct=<receiptId>: open the terminal pre-filled with a posted receipt so it can be edited.
  let correction: ReceiptCorrection | undefined;
  if (correct) {
    if (!(REVERSAL_ROLES as readonly string[]).includes(user.role)) return <Forbidden />;
    const r = await getReceipt(user, correct.slice(0, 64)).catch(() => null);
    if (!r || r.status !== "POSTED") {
      return (
        <main className="p-6">
          <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="correction.notEditable" /></p>
        </main>
      );
    }
    correction = {
      id: r.id,
      receiptNumber: r.receiptNumber,
      memberNumber: r.member.memberNumber,
      dateText: formatDateBd(r.receiptDate),
      mode: r.paymentMode,
      reference: r.bankOrMfsReference ?? "",
      lines: r.lineItems.map((l) => ({
        rowCode: l.rowCode,
        subTypeKey: l.subTypeKey,
        targetId: l.targetSubAccountId,
        amount: l.amount.toFixed(2),
        note: l.rowCode === "15" ? (l.descriptionEn.split(" — ").slice(1).join(" — ") ?? "") : "",
      })),
    };
  }
  const org = await getPrintOrg();
  return <ReceiptTerminal org={org} initialMemberNo={correction?.memberNumber ?? member?.slice(0, 40) ?? ""} correction={correction} />;
}
