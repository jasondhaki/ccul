"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, toBengaliDigits } from "@/lib/formatters";
import type { MyBatch } from "@/modules/collections/field";

const BADGE: Record<MyBatch["status"], string> = {
  OPEN: "bg-blue-100 text-blue-800",
  SUBMITTED: "bg-amber-100 text-amber-900",
  VERIFIED: "bg-green-100 text-green-800",
  DISCREPANCY: "bg-red-100 text-red-800",
};

export function BatchList({ batches }: { batches: MyBatch[] }) {
  const { t, locale, formatMoney } = useLanguage();
  const bn = locale === "bn";
  const d = (s: string) => (bn ? toBengaliDigits(s) : s);
  const router = useRouter();
  const [armed, setArmed] = useState<string | null>(null); // two-tap confirm instead of a blocking dialog
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (id: string) => {
    if (armed !== id) return setArmed(id);
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/collections/batches/${id}/submit`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      setMsg(res.ok ? { ok: true, text: t("field.submitted") } : { ok: false, text: body.message ?? body.error ?? `HTTP ${res.status}` });
      if (res.ok) router.refresh();
    } catch {
      setMsg({ ok: false, text: t("field.retry") });
    } finally {
      setArmed(null);
      setBusy(false);
    }
  };

  return (
    <main className="space-y-3 p-3">
      <h1 className="text-lg font-semibold">{t("fieldNav.myBatch")}</h1>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`rounded p-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
          {msg.text}
        </p>
      )}
      {batches.length === 0 && <p className="py-8 text-center text-gray-500">{t("field.noBatch")}</p>}
      {batches.map((b) => (
        <section key={b.id} className="space-y-2 rounded-lg border bg-white p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-mono text-sm">{b.batchNumber}</div>
              <div className="text-xs text-gray-600">
                {formatDateBd(b.collectionDate, locale)} · {t("field.slips", { count: b.items.length })}
              </div>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-xs ${BADGE[b.status]}`}>{t(`status.${b.status}`)}</span>
          </div>
          <dl className="grid grid-cols-2 gap-1 text-sm">
            <dt className="text-gray-600">{t("field.expectedCash")}</dt>
            <dd className="text-right font-semibold">{formatMoney(b.totalExpectedCash)}</dd>
            {b.totalMfs !== "0.00" && (
              <>
                <dt className="text-gray-600">{t("field.mfsTotal")}</dt>
                <dd className="text-right">{formatMoney(b.totalMfs)}</dd>
              </>
            )}
          </dl>
          {b.discrepancyNotes && <p className="rounded bg-red-50 p-2 text-sm text-red-800">{t("field.managerNote", { note: b.discrepancyNotes })}</p>}
          <ul className="divide-y text-sm">
            {b.items.map((i) => (
              <li key={i.id} className="flex justify-between gap-2 py-1.5">
                <span>
                  {bn && i.nameBn ? i.nameBn : i.nameEn} <span className="text-gray-500">#{d(i.memberNumber)}</span>
                  <span className="block font-mono text-xs text-gray-500">
                    {i.slipNo}
                    {i.paymentMode !== "CASH" && ` · ${t(`paymentModes.${i.paymentMode}`)} ${i.externalTrxId ?? ""}`}
                  </span>
                </span>
                <span className="text-right">
                  {formatMoney(i.total)}
                  {i.posted && <span className="block text-xs text-green-700">✓ {t("field.posted")}</span>}
                </span>
              </li>
            ))}
          </ul>
          {b.status === "OPEN" && b.items.length > 0 && (
            <>
              {armed === b.id && <p className="text-sm text-amber-900">{t("field.confirmSubmit")}</p>}
              <button
                type="button"
                disabled={busy}
                onClick={() => submit(b.id)}
                className={`min-h-14 w-full rounded-lg text-base font-semibold text-white disabled:opacity-50 ${armed === b.id ? "bg-amber-600" : "bg-blue-800"}`}
              >
                {busy ? t("common.loading") : `📤 ${t("field.submitBatch")}`}
              </button>
            </>
          )}
        </section>
      ))}
    </main>
  );
}
