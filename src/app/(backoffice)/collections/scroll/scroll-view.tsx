"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, parseDateBd, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { isoDate } from "@/lib/interest-calculator";
import { RECEIPT_CODE_LIST } from "@/lib/receipt-codes";
import type { DailyScroll } from "@/modules/collections/queries";

export function ScrollView({ scroll }: { scroll: DailyScroll }) {
  const { t, locale, formatMoney } = useLanguage();
  const router = useRouter();
  const [dateText, setDateText] = useState(formatDateBd(scroll.date));
  const [bad, setBad] = useState(false);
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  const amt = (v: string | undefined) => (v ? formatMoney(v, { symbol: false }) : "");

  const go = () => {
    try {
      router.push(`/collections/scroll?date=${isoDate(parseDateBd(dateText))}`);
      setBad(false);
    } catch {
      setBad(true);
    }
  };

  return (
    <main className="space-y-4 p-4 print:p-0">
      <style>{"@page { size: A4 landscape; margin: 8mm; }"}</style>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-blue-900">{t("scroll.title")}</h1>
          <p className="text-sm text-stone-600">{formatDateBd(scroll.date, locale)}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2 print:hidden">
          <label className="text-sm">
            <span className="block text-stone-600">{t("scroll.date")} (DD-MM-YYYY)</span>
            <input value={dateText} onChange={(e) => setDateText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} aria-invalid={bad}
              className={`rounded border px-2 py-1.5 font-mono ${bad ? "border-rose-500" : "border-stone-400"}`} />
          </label>
          <button type="button" onClick={go} className="min-h-10 rounded-md border border-stone-400 px-3 text-sm hover:bg-stone-100">{t("scroll.show")}</button>
          <button type="button" onClick={() => window.print()} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">🖨 {t("actions.print")}</button>
          <Link href="/collections/batches" className="min-h-10 rounded-md border px-4 py-2 text-sm font-medium hover:bg-stone-50">{t("nav.batches")}</Link>
          <Link href="/collections/new"className="min-h-10 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">{t("actions.newReceipt")}</Link>
        </div>
      </div>

      {scroll.rows.length === 0 ? (
        <p className="rounded-md bg-stone-50 p-4 text-stone-600">{t("scroll.empty")}</p>
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded border border-stone-300 print:max-h-none print:overflow-visible">
          <table className="w-full border-collapse text-sm print:text-[8pt]">
            <thead className="sticky top-0 bg-stone-100">
              <tr className="text-left">
                <th className="px-2 py-1">{t("scroll.scrollNo")}</th>
                <th className="px-2">{t("scroll.receiptNo")}</th>
                <th className="px-2">{t("scroll.memberNo")}</th>
                <th className="px-2">{t("scroll.memberName")}</th>
                {RECEIPT_CODE_LIST.map((c) => <th key={c} className="px-2 text-right font-mono" title={t(`receipt.codes.${c}` as TranslationKey)}>{d(c)}</th>)}
                <th className="px-2 text-right">{t("scroll.rowTotal")}</th>
              </tr>
            </thead>
            <tbody>
              {scroll.rows.map((r) => (
                <tr key={r.id} className={`border-t border-stone-200 ${r.status === "REVERSED" ? "text-stone-400 line-through" : ""}`}>
                  <td className="px-2 py-1 font-mono tabular-nums">{d(String(r.scrollNumber))}</td>
                  <td className="px-2 font-mono"><Link href={`/collections/receipts/${r.id}`} className="text-blue-800 underline print:no-underline">{d(r.receiptNumber)}</Link></td>
                  <td className="px-2 font-mono">{d(r.memberNumber)}</td>
                  <td className="max-w-48 truncate px-2">{locale === "bn" ? r.memberNameBn : r.memberNameEn}{r.paymentMode !== "CASH" && <span className="ml-1 text-xs text-stone-500">({t(`paymentModes.${r.paymentMode}` as TranslationKey)})</span>}</td>
                  {RECEIPT_CODE_LIST.map((c) => <td key={c} className="px-2 text-right font-mono tabular-nums">{amt(r.byCode[c])}</td>)}
                  <td className="px-2 text-right font-mono font-semibold tabular-nums">{amt(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 bg-blue-50 font-semibold">
              <tr className="border-t-2 border-blue-900">
                <td colSpan={4} className="px-2 py-1.5">{t("scroll.columnTotal")}</td>
                {RECEIPT_CODE_LIST.map((c) => <td key={c} className="px-2 text-right font-mono tabular-nums">{scroll.totals[c] === "0.00" ? "" : amt(scroll.totals[c])}</td>)}
                <td className="px-2 text-right font-mono tabular-nums text-emerald-700">{amt(scroll.grandTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-6 text-sm">
        <p>{t("scroll.grandTotal")}: <b className="font-mono">{formatMoney(scroll.grandTotal)}</b></p>
        <p>{t("scroll.cashTotal")}: <b className="font-mono">{formatMoney(scroll.cashTotal)}</b></p>
      </div>
      {scroll.rows.some((r) => r.status === "REVERSED") && <p className="text-xs text-stone-500">{t("scroll.reversedNote")}</p>}
    </main>
  );
}
