"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, parseDateBd } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { isoDate } from "@/lib/interest-calculator";

interface Voucher {
  id: string;
  voucherNumber: string;
  voucherDate: string;
  voucherType: string;
  payeeName: string;
  amount: string;
  paymentMode: string;
  narration: string;
  status: string;
  member: { memberNumber: string; fullNameEn: string } | null;
  preparedBy: { fullNameEn: string };
}

const INFLOW_LIKE = new Set(["BANK_CONTRA"]);

export function VoucherList({ vouchers, from, to, canCreate }: { vouchers: Voucher[]; from: string; to: string; canCreate: boolean }) {
  const { t, locale, formatMoney } = useLanguage();
  const router = useRouter();
  const [range, setRange] = useState({ from: formatDateBd(from), to: formatDateBd(to) });
  const [bad, setBad] = useState(false);
  const go = () => {
    try {
      router.push(`/vouchers?from=${isoDate(parseDateBd(range.from))}&to=${isoDate(parseDateBd(range.to))}`);
      setBad(false);
    } catch {
      setBad(true);
    }
  };
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-xl font-semibold text-blue-900">{t("voucher.listTitle")}</h1>
        <div className="flex flex-wrap items-end gap-2">
          {(["from", "to"] as const).map((k) => (
            <label key={k} className="text-sm">
              <span className="block text-stone-600">{t(`voucher.${k}`)}</span>
              <input value={range[k]} onChange={(e) => setRange({ ...range, [k]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && go()} aria-invalid={bad}
                className={`w-32 rounded border px-2 py-1.5 font-mono ${bad ? "border-rose-500" : "border-stone-400"}`} />
            </label>
          ))}
          <button type="button" onClick={go} className="min-h-10 rounded-md border border-stone-400 px-3 text-sm hover:bg-stone-100">{t("scroll.show")}</button>
          {canCreate && <Link href="/vouchers/new" className="min-h-10 rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700">{t("voucher.new")}</Link>}
        </div>
      </div>
      {vouchers.length === 0 ? (
        <p className="rounded-md bg-stone-50 p-4 text-stone-600">{t("voucher.empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded border border-stone-300">
          <table className="w-full text-sm">
            <thead className="bg-stone-100 text-left">
              <tr>
                <th className="px-3 py-2">{t("voucher.voucherNo")}</th>
                <th className="px-3">{t("scroll.date")}</th>
                <th className="px-3">{t("voucher.type")}</th>
                <th className="px-3">{t("voucher.payee")}</th>
                <th className="px-3">{t("voucher.narration")}</th>
                <th className="px-3 text-right">{t("voucher.amount")}</th>
                <th className="px-3">{t("voucher.preparedBy")}</th>
              </tr>
            </thead>
            <tbody>
              {vouchers.map((v) => (
                <tr key={v.id} className={`border-t border-stone-200 ${v.status === "REVERSED" ? "text-stone-400 line-through" : ""}`}>
                  <td className="px-3 py-1.5 font-mono">{v.voucherNumber}</td>
                  <td className="px-3 font-mono">{formatDateBd(v.voucherDate, locale)}</td>
                  <td className="px-3">{t(`voucher.types.${v.voucherType}` as TranslationKey)}</td>
                  <td className="px-3">{v.member ? `${v.member.memberNumber} · ${v.member.fullNameEn}` : v.payeeName}</td>
                  <td className="max-w-64 truncate px-3" title={v.narration}>{v.narration}</td>
                  <td className={`px-3 text-right font-mono tabular-nums ${INFLOW_LIKE.has(v.voucherType) ? "" : "text-rose-700"}`}>{formatMoney(v.amount)}</td>
                  <td className="px-3">{v.preparedBy.fullNameEn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
