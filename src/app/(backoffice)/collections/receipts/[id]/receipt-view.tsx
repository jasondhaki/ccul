"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { ReceiptPrint, type PrintableReceipt, type PrintLayout, type PrintOrg } from "@/components/receipt-print";
import { normalizeBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";

type Receipt = PrintableReceipt & {
  id: string;
  reversedReason: string | null;
  reversedAt: string | null;
  reversedBy: { fullNameEn: string } | null;
};

export function ReceiptView({ receipt, org, canReverse, autoPrint = false }: { receipt: Receipt; org: PrintOrg; canReverse: boolean; autoPrint?: boolean }) {
  const { t, formatDate } = useLanguage();
  const router = useRouter();
  const [layout, setLayout] = useState<PrintLayout>("a5");
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("cmccul.receiptLayout");
      if (saved === "a5" || saved === "thermal") setLayout(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    if (!autoPrint) return;
    const id = requestAnimationFrame(() => window.print());
    return () => cancelAnimationFrame(id);
  }, [autoPrint]);

  const reverse = async () => {
    setError(null);
    if (reason.trim().length < 5) return setError(t("validation.required"));
    setBusy(true);
    try {
      const res = await fetch(`/api/receipts/${receipt.id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim(), pin }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `terminal.errors.${body.error ?? ""}` as TranslationKey;
        const msg = t(key);
        setError(msg === key ? (body.message ?? t("terminal.errors.generic")) : msg);
        return;
      }
      setOpen(false);
      setPin("");
      router.refresh();
    } catch {
      setError(t("terminal.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-[230mm] space-y-4 p-4 print:m-0 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="text-xl font-semibold text-blue-900">
          {t("receipt.title")} #{receipt.receiptNumber}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <select value={layout} onChange={(e) => setLayout(e.target.value as PrintLayout)} aria-label={t("terminal.printLayout")} className="rounded border border-stone-300 px-2 py-1.5 text-sm">
            <option value="a5">{t("terminal.layoutA5")}</option>
            <option value="thermal">{t("terminal.layoutThermal")}</option>
          </select>
          <button type="button" onClick={() => window.print()} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">🖨 {t("actions.print")}</button>
          {canReverse && (
            <Link href={`/collections/new?correct=${receipt.id}`} className="min-h-10 rounded-md border border-amber-400 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50">
              ✏️ {t("actions.edit")}
            </Link>
          )}
          {canReverse && (
            <button type="button" onClick={() => setOpen(true)} className="min-h-10 rounded-md border border-rose-300 px-4 text-sm font-medium text-rose-700 hover:bg-rose-50">
              {t("actions.reverse")}
            </button>
          )}
          <Link href="/collections/new" className="min-h-10 rounded-md border border-stone-300 px-4 py-2 text-sm hover:bg-stone-100">{t("actions.newReceipt")}</Link>
        </div>
      </div>

      {receipt.status === "REVERSED" && (
        <p role="status" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 print:hidden">
          {t("terminal.reversedBanner", {
            date: receipt.reversedAt ? formatDate(receipt.reversedAt) : "",
            name: receipt.reversedBy?.fullNameEn ?? "",
            reason: receipt.reversedReason ?? "",
          })}
        </p>
      )}

      <div className="overflow-x-auto rounded border border-stone-300 shadow-sm print:overflow-visible print:border-0 print:shadow-none">
        <ReceiptPrint receipt={receipt} org={org} layout={layout} />
      </div>

      {open && (
        <div role="dialog" aria-modal="true" aria-labelledby="rev-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 print:hidden">
          <div className="w-full max-w-md space-y-3 rounded-lg bg-white p-5 shadow-xl">
            <h2 id="rev-title" className="text-lg font-semibold text-rose-700">{t("terminal.reverseTitle")} #{receipt.receiptNumber}</h2>
            <p className="text-sm text-stone-700">{t("terminal.reverseWarning")}</p>
            <label className="block text-sm">
              {t("terminal.reason")}
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} autoFocus className="mt-1 w-full rounded border border-stone-300 p-2" />
            </label>
            <label className="block text-sm">
              {t("terminal.pin")}
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(normalizeBengaliDigits(e.target.value).replace(/\D/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && void reverse()}
                className="mt-1 w-full rounded border border-stone-300 p-2 font-mono tracking-[0.4em]"
              />
            </label>
            {error && <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="min-h-10 rounded-md border border-stone-300 px-4 text-sm">{t("actions.cancel")}</button>
              <button type="button" onClick={() => void reverse()} disabled={busy || pin.length !== 6} className="min-h-10 rounded-md bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50">
                {busy ? t("terminal.saving") : t("terminal.reverseConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
