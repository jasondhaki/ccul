"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, normalizeBengaliDigits, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { Decimal, money, sum } from "@/lib/money";
import { NOTE_DENOMINATIONS } from "@/lib/receipt-codes";
import type { ReviewBatch } from "@/modules/collections/batches";
import { BATCH_BADGE } from "./batch-list-pane";

const digits = (s: string) => normalizeBengaliDigits(s).replace(/[^\d]/g, "").slice(0, 6);
const loose = (s: string): Decimal | null => {
  const v = normalizeBengaliDigits(s).replace(/[,\s৳]/g, "");
  if (v === "") return money(0);
  return /^\d{1,13}(\.\d{1,2})?$/.test(v) ? money(v) : null;
};

export function BatchDesk({ batch, canVerify, varianceGl }: { batch: ReviewBatch; canVerify: boolean; varianceGl: { shortage: string; excess: string } }) {
  const { t, locale, formatMoney } = useLanguage();
  const bn = locale === "bn";
  const d = (s: string) => (bn ? toBengaliDigits(s) : s);
  const router = useRouter();
  const reviewable = batch.status === "SUBMITTED" || batch.status === "DISCREPANCY";

  const [notes, setNotes] = useState<Record<string, string>>({});
  const [looseText, setLooseText] = useState("");
  const [remark, setRemark] = useState("");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const looseCash = loose(looseText);
  const counted = sum([...NOTE_DENOMINATIONS.map((n) => money(n).mul(Number(notes[n] || 0))), looseCash ?? money(0)]);
  const variance = counted.minus(money(batch.totalExpectedCash));

  const send = async (action: "POST" | "FLAG") => {
    if (busy || looseCash === null) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/collections/batches/${batch.id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          totalSubmittedCash: counted.toFixed(2),
          denominations: Object.fromEntries(NOTE_DENOMINATIONS.map((n) => [String(n), Number(notes[n] || 0)])),
          looseCash: looseCash.toFixed(2),
          discrepancyNotes: remark.trim() || undefined,
          acceptVariance: accept,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const issues = Array.isArray(body.issues) ? body.issues.map((i: { message: string }) => t(i.message as TranslationKey)).join(" ") : null;
        setMsg({ ok: false, text: body.message ?? issues ?? body.error ?? `HTTP ${res.status}` });
        return;
      }
      setMsg({ ok: true, text: action === "POST" ? t("batchDesk.posted", { count: batch.items.filter((i) => !i.receiptId).length }) : t("batchDesk.flagged") });
      router.refresh();
    } catch {
      setMsg({ ok: false, text: t("field.retry") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4 rounded-md border bg-white p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-mono text-lg">{batch.batchNumber}</h2>
          <p className="text-sm text-stone-600">
            {t("batchDesk.officer")}: {bn && batch.officerBn ? batch.officerBn : batch.officerEn} · {formatDateBd(batch.collectionDate, locale)} · {t("batchDesk.items", { count: batch.items.length })}
          </p>
          {batch.verifiedBy && <p className="text-sm text-green-800">{t("batchDesk.verifiedBy", { name: batch.verifiedBy })}</p>}
        </div>
        <span className={`rounded-full px-2 py-0.5 text-sm ${BATCH_BADGE[batch.status]}`}>{t(`status.${batch.status}`)}</span>
      </header>
      {batch.discrepancyNotes && <p className="rounded bg-red-50 p-2 text-sm text-red-800">{batch.discrepancyNotes}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-stone-600">
            <tr>
              <th className="px-2 py-1">{t("batchDesk.slip")}</th>
              <th className="px-2 py-1">{t("batchDesk.member")}</th>
              <th className="px-2 py-1">{t("batchDesk.mode")}</th>
              <th className="px-2 py-1 text-right">{t("batchDesk.amount")}</th>
              <th className="px-2 py-1">{t("batchDesk.receipt")}</th>
            </tr>
          </thead>
          <tbody>
            {batch.items.map((i) => (
              <tr key={i.id} className="border-t align-top">
                <td className="px-2 py-1 font-mono text-xs">{i.slipNo}</td>
                <td className="px-2 py-1">
                  {d(i.memberNumber)} · {bn && i.nameBn ? i.nameBn : i.nameEn}
                  <ul className="text-xs text-stone-600">
                    {i.lines.map((l) => (
                      <li key={`${l.subTypeKey}:${l.targetSubAccountId}`}>
                        {d(l.rowCode)} {t(`receipt.subTypes.${l.subTypeKey}` as TranslationKey)} {l.accountNumber ?? ""} — {formatMoney(l.amount)}
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="px-2 py-1">
                  {t(`paymentModes.${i.paymentMode}`)}
                  {i.externalTrxId && <span className="block font-mono text-xs">{i.externalTrxId}</span>}
                </td>
                <td className="px-2 py-1 text-right font-medium">{formatMoney(i.total)}</td>
                <td className="px-2 py-1">
                  {i.receiptId ? (
                    <Link href={`/collections/receipts/${i.receiptId}`} className="text-blue-800 underline">
                      {d(i.receiptNumber ?? "")}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dl className="grid grid-cols-2 gap-1 text-sm sm:max-w-sm">
        <dt className="text-stone-600">{t("batchDesk.expectedCash")}</dt>
        <dd className="text-right font-semibold">{formatMoney(batch.totalExpectedCash)}</dd>
        {batch.totalMfs !== "0.00" && (
          <>
            <dt className="text-stone-600">{t("batchDesk.mfsTotal")}</dt>
            <dd className="text-right">{formatMoney(batch.totalMfs)}</dd>
          </>
        )}
        {!reviewable && (
          <>
            <dt className="text-stone-600">{t("batchDesk.submittedCash")}</dt>
            <dd className="text-right">{formatMoney(batch.totalSubmittedCash)}</dd>
          </>
        )}
      </dl>

      {reviewable && !canVerify && <p className="text-sm text-stone-600">{t("batchDesk.readOnly")}</p>}
      {reviewable && canVerify && (
        <div className="space-y-3 border-t pt-3">
          <fieldset>
            <legend className="mb-2 font-semibold">{t("batchDesk.counter")}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {NOTE_DENOMINATIONS.map((n) => (
                <label key={n} className="text-sm">
                  <span className="block text-stone-600">{t("batchDesk.note", { value: n })}</span>
                  <span className="flex items-center gap-1">
                    <input
                      inputMode="numeric"
                      value={notes[n] ?? ""}
                      onChange={(e) => setNotes((x) => ({ ...x, [n]: digits(e.target.value) }))}
                      className="min-h-10 w-20 rounded border px-2 text-right"
                      placeholder="0"
                    />
                    <span className="text-xs text-stone-500">= {formatMoney(money(n).mul(Number(notes[n] || 0)))}</span>
                  </span>
                </label>
              ))}
              <label className="text-sm">
                <span className="block text-stone-600">{t("batchDesk.looseCash")}</span>
                <input
                  inputMode="decimal"
                  value={looseText}
                  onChange={(e) => setLooseText(e.target.value)}
                  className={`min-h-10 w-28 rounded border px-2 text-right ${looseCash === null ? "border-red-500" : ""}`}
                  placeholder="0"
                />
              </label>
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-stone-50 p-3">
            <span>
              {t("batchDesk.countedTotal")}: <strong>{formatMoney(counted)}</strong>
            </span>
            <span className={variance.isZero() ? "text-green-800" : "font-semibold text-red-700"}>
              {variance.isZero()
                ? `✓ ${t("batchDesk.balanced")}`
                : variance.isNeg()
                  ? t("batchDesk.shortage", { amount: formatMoney(variance.abs()) })
                  : t("batchDesk.excess", { amount: formatMoney(variance) })}
            </span>
          </div>
          <label className="block text-sm">
            <span className="text-stone-600">{t("batchDesk.notes")}</span>
            <textarea value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={500} rows={2} className="mt-1 w-full rounded border p-2" />
          </label>
          {!variance.isZero() && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="h-4 w-4" />
              {t("batchDesk.acceptVariance", { gl: variance.isNeg() ? varianceGl.shortage : varianceGl.excess })}
            </label>
          )}
          {msg && (
            <p role={msg.ok ? "status" : "alert"} className={`rounded p-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
              {msg.text}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || looseCash === null || (!variance.isZero() && (!accept || remark.trim().length < 5))}
              onClick={() => send("POST")}
              className="min-h-11 rounded-md bg-emerald-700 px-4 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? t("common.loading") : `✅ ${t("batchDesk.verifyPost")}`}
            </button>
            {batch.status === "SUBMITTED" && (
              <button
                type="button"
                disabled={busy || remark.trim().length < 5}
                onClick={() => send("FLAG")}
                className="min-h-11 rounded-md border border-red-300 px-4 font-medium text-red-800 hover:bg-red-50 disabled:opacity-50"
              >
                ⚠ {t("batchDesk.flag")}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
