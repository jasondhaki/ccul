"use client";

import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";

type Period = "JAN_JUN" | "JUL_DEC";
interface Preview {
  year: number;
  period: Period;
  postingDate: string;
  complete: boolean;
  totalInterest: string;
  postable: number;
  rows: {
    savingsAccountId: string;
    accountNumber: string;
    memberNumber: string;
    memberNameEn: string;
    memberNameBn: string;
    rate: string;
    months: { month: number; minimumBalance: string }[];
    interest: string;
    alreadyPosted: boolean;
  }[];
}

export function InterestRunner({ initial, canPost, currentYear }: { initial: { year: number; period: Period }; canPost: boolean; currentYear: number }) {
  const { t, locale, formatMoney } = useLanguage();
  const [year, setYear] = useState(initial.year);
  const [period, setPeriod] = useState<Period>(initial.period);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);

  const call = async (mode: "PREVIEW" | "POST") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/savings/biannual-interest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, year, period }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `savingsInterest.errors.${body.error ?? ""}` as TranslationKey;
        const msg = t(key);
        setError(msg === key ? (body.message ?? t("savingsInterest.errors.generic")) : msg);
        return null;
      }
      return body;
    } catch {
      setError(t("savingsInterest.errors.generic"));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const runPreview = async () => {
    setDone(null);
    setConfirmed(false);
    const body = await call("PREVIEW");
    if (body) setPreview(body as Preview);
  };
  const runPost = async () => {
    const body = await call("POST");
    if (!body) return;
    setDone(t("savingsInterest.done", { count: body.posted, total: formatMoney(body.totalInterest), entry: body.entryNumber }));
    setConfirmed(false);
    const fresh = await call("PREVIEW");
    if (fresh) setPreview(fresh as Preview);
  };

  const monthCols = period === "JAN_JUN" ? [1, 2, 3, 4, 5, 6] : [7, 8, 9, 10, 11, 12];
  const shown = preview && preview.year === year && preview.period === period ? preview : null;

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-6">
      <h1 className="text-xl font-semibold text-blue-900">{t("savingsInterest.title")}</h1>
      <p className="text-sm text-stone-600">{t("savingsInterest.intro")}</p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="block text-stone-600">{t("savingsInterest.year")}</span>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="rounded border border-stone-400 px-2 py-2">
            {Array.from({ length: 5 }, (_, i) => currentYear - i).map((y) => <option key={y} value={y}>{d(String(y))}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-stone-600">{t("savingsInterest.period")}</span>
          <select value={period} onChange={(e) => setPeriod(e.target.value as Period)} className="rounded border border-stone-400 px-2 py-2">
            <option value="JAN_JUN">{t("savingsInterest.JAN_JUN")}</option>
            <option value="JUL_DEC">{t("savingsInterest.JUL_DEC")}</option>
          </select>
        </label>
        <button type="button" onClick={() => void runPreview()} disabled={busy} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50">
          {busy ? t("common.loading") : t("savingsInterest.preview")}
        </button>
      </div>

      {error && <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {done && <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{done}</p>}

      {shown && (
        <>
          {!shown.complete && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">{t("savingsInterest.notComplete", { date: formatDateBd(shown.postingDate, locale) })}</p>}
          <div className="max-h-[60vh] overflow-auto rounded border border-stone-300">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-stone-100 text-left">
                <tr>
                  <th className="px-2 py-2">{t("savingsInterest.member")}</th>
                  <th className="px-2">{t("savingsInterest.account")}</th>
                  {monthCols.map((m) => <th key={m} className="px-2 text-right">{t(`savingsInterest.months.${m}` as TranslationKey)}</th>)}
                  <th className="px-2 text-right">{t("savingsInterest.rate")}</th>
                  <th className="px-2 text-right">{t("savingsInterest.interest")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.rows.map((r) => (
                  <tr key={r.savingsAccountId} className={`border-t border-stone-200 ${r.alreadyPosted ? "text-stone-400" : ""}`}>
                    <td className="px-2 py-1">{d(r.memberNumber)} · {locale === "bn" ? r.memberNameBn : r.memberNameEn}</td>
                    <td className="px-2 font-mono">{r.accountNumber}</td>
                    {r.months.map((m) => <td key={m.month} className="px-2 text-right font-mono tabular-nums">{formatMoney(m.minimumBalance, { symbol: false })}</td>)}
                    <td className="px-2 text-right font-mono">{d(r.rate)}</td>
                    <td className="px-2 text-right font-mono font-semibold tabular-nums">
                      {formatMoney(r.interest)}
                      {r.alreadyPosted && <span className="block text-xs font-normal">{t("savingsInterest.posted")}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-blue-50 font-semibold">
                <tr className="border-t-2 border-blue-900">
                  <td colSpan={2 + monthCols.length + 1} className="px-2 py-2">{t("savingsInterest.total")} · {t("savingsInterest.accounts", { count: shown.postable })}</td>
                  <td className="px-2 text-right font-mono tabular-nums text-emerald-700">{formatMoney(shown.totalInterest)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {canPost && shown.complete && shown.postable > 0 && (
            <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-4">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 size-5" />
                {t("savingsInterest.confirm", { count: shown.postable, total: formatMoney(shown.totalInterest) })}
              </label>
              <button type="button" onClick={() => void runPost()} disabled={!confirmed || busy} className="min-h-11 rounded-md bg-emerald-600 px-5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                {t("savingsInterest.post")}
              </button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
