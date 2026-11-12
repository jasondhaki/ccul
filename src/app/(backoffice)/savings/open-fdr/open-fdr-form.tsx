"use client";

import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { MemberPicker, type PickedMember } from "@/components/member-picker";
import { formatDateBd, normalizeBengaliDigits, parseDateBd, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { addMonths, FDR_TENURE_MONTHS, fdrInterest, isoDate, type FdrPayoutMode } from "@/lib/interest-calculator";
import { amountInWords } from "@/lib/number-to-words";

const MODES: FdrPayoutMode[] = ["AT_MATURITY", "MONTHLY", "QUARTERLY", "YEARLY"];

export function OpenFdrForm() {
  const { t, locale, formatMoney } = useLanguage();
  const [member, setMember] = useState<PickedMember | null>(null);
  const [principal, setPrincipal] = useState("");
  const [tenure, setTenure] = useState<number>(12);
  const [rate, setRate] = useState("9.00");
  const [mode, setMode] = useState<FdrPayoutMode>("AT_MATURITY");
  const [startText, setStartText] = useState(() => formatDateBd(new Date()));
  const [autoRenew, setAutoRenew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ id: string; accountNumber: string; memberNumber: string } | null>(null);
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);

  const p = normalizeBengaliDigits(principal).replace(/[,\s৳]/g, "");
  const r = normalizeBengaliDigits(rate).trim();
  const validP = /^\d{1,13}(\.\d{1,2})?$/.test(p) && Number(p) >= 1000;
  const validR = /^\d{1,2}(\.\d{1,2})?$/.test(r) && Number(r) > 0 && Number(r) <= 20;
  const quote = validP && validR ? fdrInterest({ principal: p, annualRatePercent: r, tenureMonths: tenure, payoutMode: mode }) : null;
  let start: Date | null = null;
  try {
    start = parseDateBd(startText);
  } catch {
    start = null;
  }

  const submit = async () => {
    setError(null);
    if (!member) return setError(t("validation.required"));
    if (!validP) return setError(t("schemes.errors.FDR_MIN_PRINCIPAL"));
    if (!validR) return setError(t("schemes.errors.INVALID_RATE"));
    if (!start) return setError(t("validation.invalidDate"));
    setBusy(true);
    try {
      const res = await fetch("/api/savings/fdr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: member.id, principalAmount: p, tenureMonths: tenure, interestRate: r, payoutMode: mode, startDate: isoDate(start), autoRenew }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `schemes.errors.${body.error ?? ""}` as TranslationKey;
        const msg = t(key);
        return setError(msg === key ? t("schemes.errors.generic") : msg);
      }
      setOpened({ id: body.id, accountNumber: body.accountNumber, memberNumber: body.memberNumber });
      setPrincipal("");
    } catch {
      setError(t("schemes.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const field = "mt-1 w-full rounded border border-stone-400 bg-white px-3 py-2";
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="text-xl font-semibold text-blue-900">{t("schemes.openFdrTitle")}</h1>
      <section className="space-y-4 rounded-lg border border-stone-300 bg-white p-5">
        <div className="text-sm">
          <span className="mb-1 block">{t("schemes.member")}</span>
          <MemberPicker value={member} onChange={(m) => { setMember(m); setOpened(null); }} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            {t("schemes.principal")}
            <input value={principal} onChange={(e) => setPrincipal(e.target.value)} inputMode="decimal" placeholder="100000" className={`${field} text-right font-mono tabular-nums`} />
            {validP && <span className="mt-1 block text-xs text-stone-600">{locale === "bn" ? amountInWords(p).bn : amountInWords(p).en}</span>}
          </label>
          <label className="block text-sm">
            {t("schemes.rate")}
            <input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" className={`${field} text-right font-mono`} />
          </label>
          <label className="block text-sm">
            {t("schemes.tenure")}
            <select value={tenure} onChange={(e) => setTenure(Number(e.target.value))} className={field}>
              {FDR_TENURE_MONTHS.map((m) => <option key={m} value={m}>{t("schemes.months", { n: m })}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            {t("schemes.payoutMode")}
            <select value={mode} onChange={(e) => setMode(e.target.value as FdrPayoutMode)} className={field}>
              {MODES.map((m) => <option key={m} value={m}>{t(`schemes.payoutModes.${m}` as TranslationKey)}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            {t("schemes.startDate")} (DD-MM-YYYY)
            <input value={startText} onChange={(e) => setStartText(e.target.value)} inputMode="numeric" className={`${field} font-mono`} />
          </label>
          <label className="mt-6 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} className="size-5" />
            {t("schemes.autoRenew")}
          </label>
        </div>

        {quote && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md bg-stone-50 p-3 text-sm">
            <dt className="text-stone-600">{t("schemes.totalInterest")}</dt><dd className="font-mono">{formatMoney(quote.totalInterest)}</dd>
            {quote.periodicPayout && (<><dt className="text-stone-600">{t("schemes.periodicPayout")}</dt><dd className="font-mono">{formatMoney(quote.periodicPayout)} × {d(String(quote.payoutCount))}</dd></>)}
            <dt className="text-stone-600">{t("schemes.maturity")}</dt><dd className="font-mono font-semibold text-emerald-700">{formatMoney(quote.maturityAmount)}</dd>
            <dt className="text-stone-600">{t("schemes.maturityDate")}</dt><dd className="font-mono">{start ? formatDateBd(addMonths(start, tenure), locale) : "—"}</dd>
          </dl>
        )}

        {error && <p role="alert" className="rounded-md bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
        {opened && (
          <p role="status" className="space-x-3 rounded-md bg-emerald-50 p-2 text-sm text-emerald-800">
            <span>{t("schemes.opened", { no: opened.accountNumber })}</span>
            <Link href={`/collections/new?member=${encodeURIComponent(opened.memberNumber)}`} className="underline">{t("schemes.collectNext")}</Link>
            <Link href={`/savings/fdr/${opened.id}/certificate`} className="underline">{t("schemes.certificate")}</Link>
          </p>
        )}
        <div className="flex justify-end">
          <button type="button" onClick={() => void submit()} disabled={busy || !member} className="min-h-11 rounded-md bg-emerald-600 px-5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? t("common.loading") : t("schemes.open")}
          </button>
        </div>
      </section>
    </main>
  );
}
