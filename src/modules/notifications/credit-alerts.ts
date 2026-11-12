/**
 * Event-driven "account credited" SMS (technical_requirements_specification.txt §4). One SMS per
 * credited account per receipt, in the exact required template:
 *   Dear A/C holder - A/C #S16267 has been credited Tk.100.00 on 27/10/2026. Current Balance: 8727.00 (The MCCHS Ltd.)
 * Runs only AFTER the posting transaction has committed; a failure here never affects the ledger.
 */
import type { SubLedgerTxType } from "@prisma/client";
import { env } from "@/env";
import { prisma } from "@/lib/db";
import { isoDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { dispatchMemberSms, type DeliveryStatus } from "@/lib/sms-gateway";

/** Movements that put money into an account (or pay down a loan/lease). Fines and fees are excluded. */
export const CREDIT_ALERT_TYPES: SubLedgerTxType[] = [
  "SHARE_DEPOSIT",
  "SAVINGS_DEPOSIT",
  "TERM_INSTALLMENT_DEPOSIT",
  "FDR_OPEN_DEPOSIT",
  "LOAN_PRINCIPAL_REPAYMENT",
  "LEASE_RENTAL_PAYMENT",
];

/** Plain 2-dp number, no grouping (the template shows `8727.00`). */
const plain = (v: { toString(): string }) => money(v).toFixed(2);
/** DD/MM/YYYY as in the template. */
const slashDate = (d: Date) => isoDate(d).split("-").reverse().join("/");

export function creditAlertText(p: { accountNo: string; amount: string; date: Date; balance: string; signature?: string }): string {
  return `Dear A/C holder - A/C #${p.accountNo} has been credited Tk.${p.amount} on ${slashDate(p.date)}. Current Balance: ${p.balance} (${p.signature ?? env.SMS_SIGNATURE})`;
}

/** Sends the credit SMS for each posted receipt. Returns one status per account messaged. */
export async function sendCreditAlerts(receiptNumbers: string[]): Promise<{ accountNo: string; status: DeliveryStatus | "DISABLED" }[]> {
  if (receiptNumbers.length === 0) return [];
  const receipts = await prisma.collectionReceipt.findMany({
    where: { receiptNumber: { in: receiptNumbers }, status: "POSTED" },
    select: { receiptNumber: true, receiptDate: true, member: { select: { id: true, mobileNumber: true } } },
  });
  const out: { accountNo: string; status: DeliveryStatus | "DISABLED" }[] = [];
  for (const r of receipts) {
    const rows = await prisma.subLedgerTransaction.findMany({
      where: { voucherNo: r.receiptNumber, transactionType: { in: CREDIT_ALERT_TYPES } },
      orderBy: { createdAt: "asc" },
      select: { referenceAccountId: true, referenceAccountNo: true, debitAmount: true, creditAmount: true, balanceAfter: true },
    });
    // A split receipt can touch the same account twice: one SMS with the total and the final balance.
    const byAccount = new Map<string, { accountNo: string; amount: ReturnType<typeof money>; balance: string }>();
    for (const row of rows) {
      const prev = byAccount.get(row.referenceAccountId);
      const amount = money(row.creditAmount).plus(row.debitAmount); // one side is always zero
      byAccount.set(row.referenceAccountId, { accountNo: row.referenceAccountNo, amount: (prev?.amount ?? money(0)).plus(amount), balance: plain(row.balanceAfter) });
    }
    for (const a of byAccount.values()) {
      if (a.amount.isZero()) continue;
      const text = creditAlertText({ accountNo: a.accountNo, amount: a.amount.toFixed(2), date: r.receiptDate, balance: a.balance });
      const status = await dispatchMemberSms({ memberId: r.member.id, recipientPhone: r.member.mobileNumber, messageBn: text, messageEn: text, triggerReason: "RECEIPT_CONFIRMATION" });
      out.push({ accountNo: a.accountNo, status });
    }
  }
  return out;
}

/** Fire-and-forget wrapper for request handlers: never delays or fails the posting response. */
export function queueCreditAlerts(receiptNumbers: string[]): void {
  if (process.env.VITEST) return; // integration tests call sendCreditAlerts directly
  sendCreditAlerts(receiptNumbers).catch((err) => console.error("[sms] credit alert failed", err));
}
