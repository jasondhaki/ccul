"use client";

import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, normalizeBengaliDigits, parseDateBd, toBengaliDigits } from "@/lib/formatters";
import { isoDate } from "@/lib/interest-calculator";
import type { YearEndPlan } from "@/modules/accounting/statements";

type Result = YearEndPlan & { journalEntryNumber: string | null };

export function YearEndWizard({ closedThrough, suggested }: { closedThrough: string | null; suggested: string }) {
  const { t, locale, formatMoney, formatDate } = useLanguage();
  const [dateText, setDateText] = useState(formatDateBd(suggested));
  const [plan, setPlan] = useState<YearEndPlan | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const d = (v: string) => (locale === "bn" ? toBengaliDigits(v) : v);

  const preview = async () => {
    setError(null);
    setPlan(null);
    let date: string;
    try {
      date = isoDate(parseDateBd(dateText));
    } catch {
      setError(t("finStatements.yearEnd.badDate"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/accounting/year-end-close?date=${date}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) setError(body.message ?? res.statusText);
      else setPlan(body as YearEndPlan);
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/accounting/year-end-close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closingDate: plan.closingDate, pin: normalizeBengaliDigits(pin) }),
      });
      const body = await res.json();
      if (!res.ok) setError(body.message ?? res.statusText);
      else setDone(body as Result);
    } finally {
      setPin("");
      setBusy(false);
    }
  };

  const Line = ({ label, v, strong }: { label: string; v: string; strong?: boolean }) => (
    <div className={`flex justify-between border-b border-stone-200 py-1 ${strong ? "font-bold" : ""}`}>
      <span>{label}</span><span className="font-mono tabular-nums">{formatMoney(v)}</span>
    </div>
  );

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-blue-900">🔒 {t("finStatements.yearEnd.title")}</h1>
        <Link href="/accounting?statement=income-expenditure" className="text-sm text-blue-900 hover:underline">← {t("finStatements.title")}</Link>
      </div>
      <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">{t("finStatements.yearEnd.intro")}</p>
      <p className="text-sm text-stone-700">
        {closedThrough ? t("finStatements.yearEnd.lockedThrough", { date: formatDate(closedThrough) }) : t("finStatements.yearEnd.neverClosed")}
      </p>

      {done ? (
        <p role="status" className="rounded-md bg-emerald-50 p-4 font-medium text-emerald-800">
          ✓ {done.journalEntryNumber
            ? t("finStatements.yearEnd.done", { date: formatDate(done.closingDate), jv: done.journalEntryNumber })
            : t("finStatements.yearEnd.doneNoJv", { date: formatDate(done.closingDate) })}
        </p>
      ) : (
        <>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void preview(); }}>
            <label className="text-sm">{t("finStatements.yearEnd.closingDate")}
              <input value={dateText} onChange={(e) => { setDateText(e.target.value); setPlan(null); }} placeholder="DD-MM-YYYY" inputMode="numeric" className="ml-2 w-32 rounded border border-stone-400 px-2 py-1 font-mono" />
            </label>
            <button type="submit" disabled={busy} className="min-h-10 rounded-md border border-stone-400 px-4 text-sm hover:bg-stone-100 disabled:opacity-50">{t("finStatements.yearEnd.preview")}</button>
          </form>

          {plan && (
            <section className="space-y-3 rounded-lg border border-stone-300 bg-white p-4">
              <p className="text-sm text-stone-600">{plan.periodFrom ? `${formatDate(plan.periodFrom)} — ` : ""}{formatDate(plan.closingDate)}</p>
              <div className="text-sm">
                <Line label={t("finStatements.totalIncome")} v={plan.totalIncome} />
                <Line label={t("finStatements.totalExpenditure")} v={plan.totalExpenditure} />
                <Line label={t("finStatements.netSurplus")} v={plan.netSurplus} strong />
              </div>
              {plan.netSurplus.startsWith("-") && <p className="text-sm text-rose-700">{t("finStatements.yearEnd.deficit")}</p>}
              <div className="rounded-md bg-blue-50 p-3 text-sm">
                <Line label={t("finStatements.yearEnd.reserve", { pct: d(plan.reservePercent) })} v={plan.statutoryReserve} />
                <Line label={t("finStatements.yearEnd.coopDev", { pct: d(plan.coopDevPercent) })} v={plan.coopDevFund} />
                <Line label={t("finStatements.yearEnd.retained")} v={plan.retainedEarnings} />
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-blue-900">{t("finStatements.yearEnd.lines")} ({d(String(plan.lines.length))})</summary>
                <table className="mt-2 w-full text-xs">
                  <thead><tr className="border-b"><th className="text-left">{t("finStatements.cols.code")}</th><th className="text-right">{t("finStatements.cols.debit")}</th><th className="text-right">{t("finStatements.cols.credit")}</th></tr></thead>
                  <tbody>{plan.lines.map((l) => (
                    <tr key={l.glAccountCode} className="border-b border-stone-100"><td className="font-mono">{l.glAccountCode}</td>
                      <td className="text-right font-mono">{l.debit === "0.00" ? "" : formatMoney(l.debit, { symbol: false })}</td>
                      <td className="text-right font-mono">{l.credit === "0.00" ? "" : formatMoney(l.credit, { symbol: false })}</td></tr>
                  ))}</tbody>
                </table>
              </details>
              {!plan.trialBalanced ? (
                <p role="alert" className="rounded bg-rose-100 p-2 text-sm font-semibold text-rose-800">{t("finStatements.yearEnd.tbMismatch")}</p>
              ) : (
                <form className="flex flex-wrap items-end gap-2 border-t border-stone-200 pt-3" onSubmit={(e) => { e.preventDefault(); void close(); }}>
                  <label className="text-sm">{t("finStatements.yearEnd.pin")}
                    <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={6} className="ml-2 w-28 rounded border border-stone-400 px-2 py-1 font-mono" />
                  </label>
                  <button type="submit" disabled={busy || pin.length < 6} className="min-h-10 rounded-md bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50">
                    {busy ? t("finStatements.yearEnd.closing") : `🔒 ${t("finStatements.yearEnd.confirm")}`}
                  </button>
                </form>
              )}
            </section>
          )}
        </>
      )}
      {error && <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    </main>
  );
}
