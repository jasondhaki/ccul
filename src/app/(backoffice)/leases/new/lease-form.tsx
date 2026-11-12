"use client";

import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { MemberPicker, type PickedMember } from "@/components/member-picker";
import { normalizeBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { businessToday, generateLeaseSchedule, makeHolidayChecker } from "@/lib/interest-calculator";

const CATEGORIES = ["VEHICLE", "AGRI_MACHINERY", "COMMERCIAL_EQUIP", "ELECTRONICS"] as const;
const clean = (s: string) => normalizeBengaliDigits(s).replace(/[,\s৳]/g, "");
const isAmt = (s: string) => /^\d{1,13}(\.\d{1,2})?$/.test(clean(s));

export function LeaseForm() {
  const { t, formatMoney } = useLanguage();
  const [member, setMember] = useState<PickedMember | null>(null);
  const [f, setF] = useState({ assetName: "", assetCategory: "VEHICLE" as (typeof CATEGORIES)[number], serialOrChassisNo: "", registrationNo: "", vendorName: "", assetCost: "", downPayment: "", totalMarkupProfit: "", totalRentals: "24", buyoutResidualAmount: "0" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; leaseNumber: string } | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const n = Number(clean(f.totalRentals));
  const preview = (() => {
    if (![f.assetCost, f.downPayment, f.totalMarkupProfit, f.buyoutResidualAmount].every(isAmt) || !Number.isInteger(n) || n < 3 || n > 120) return null;
    try {
      return generateLeaseSchedule({ assetCost: clean(f.assetCost), downPayment: clean(f.downPayment), totalMarkupProfit: clean(f.totalMarkupProfit), totalRentals: n, buyoutResidualAmount: clean(f.buyoutResidualAmount), disbursementDate: businessToday(), isHoliday: makeHolidayChecker() });
    } catch {
      return null;
    }
  })();

  const submit = async () => {
    setError(null);
    if (!member) return setError(t("validation.required"));
    if (!preview) return setError(t("validation.invalidAmount"));
    if (f.assetName.trim().length < 2 || f.vendorName.trim().length < 2) return setError(t("validation.required"));
    setBusy(true);
    try {
      const res = await fetch("/api/leases/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, memberId: member.id, assetCost: clean(f.assetCost), downPayment: clean(f.downPayment), totalMarkupProfit: clean(f.totalMarkupProfit), buyoutResidualAmount: clean(f.buyoutResidualAmount), totalRentals: n, serialOrChassisNo: f.serialOrChassisNo || undefined, registrationNo: f.registrationNo || undefined }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `leaseDesk.errors.${out.error ?? ""}` as TranslationKey;
        const msg = t(key);
        return setError(msg === key ? (out.message ?? t("leaseDesk.errors.generic")) : msg);
      }
      setDone({ id: out.id, leaseNumber: out.leaseNumber });
    } catch {
      setError(t("leaseDesk.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const field = "mt-1 w-full rounded border border-stone-400 bg-white px-3 py-2";
  const num = `${field} text-right font-mono tabular-nums`;
  return (
    <main className="mx-auto max-w-4xl space-y-4 p-6">
      <h1 className="text-xl font-semibold text-blue-900">{t("leaseDesk.new")}</h1>
      <section className="space-y-4 rounded-lg border border-stone-300 bg-white p-5">
        <div className="text-sm"><span className="mb-1 block">{t("leaseDesk.member")}</span><MemberPicker value={member} onChange={setMember} /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">{t("leaseDesk.asset")}<input value={f.assetName} onChange={set("assetName")} maxLength={150} className={field} /></label>
          <label className="block text-sm">{t("leaseDesk.category")}
            <select value={f.assetCategory} onChange={set("assetCategory")} className={field}>{CATEGORIES.map((c) => <option key={c} value={c}>{t(`leaseDesk.categories.${c}` as TranslationKey)}</option>)}</select>
          </label>
          <label className="block text-sm">{t("leaseDesk.serial")}<input value={f.serialOrChassisNo} onChange={set("serialOrChassisNo")} maxLength={80} className={`${field} font-mono`} /></label>
          <label className="block text-sm">{t("leaseDesk.registration")}<input value={f.registrationNo} onChange={set("registrationNo")} maxLength={80} className={`${field} font-mono`} /></label>
          <label className="block text-sm sm:col-span-2">{t("leaseDesk.vendor")}<input value={f.vendorName} onChange={set("vendorName")} maxLength={150} className={field} /></label>
          <label className="block text-sm">{t("leaseDesk.cost")}<input value={f.assetCost} onChange={set("assetCost")} inputMode="decimal" className={num} /></label>
          <label className="block text-sm">{t("leaseDesk.down")}<input value={f.downPayment} onChange={set("downPayment")} inputMode="decimal" className={num} /></label>
          <label className="block text-sm">{t("leaseDesk.markup")}<input value={f.totalMarkupProfit} onChange={set("totalMarkupProfit")} inputMode="decimal" className={num} /></label>
          <label className="block text-sm">{t("leaseDesk.rentals")}<input value={f.totalRentals} onChange={set("totalRentals")} inputMode="numeric" className={num} /></label>
          <label className="block text-sm">{t("leaseDesk.buyout")}<input value={f.buyoutResidualAmount} onChange={set("buyoutResidualAmount")} inputMode="decimal" className={num} /></label>
        </div>
        {preview && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md bg-stone-50 p-3 text-sm sm:grid-cols-4">
            <dt className="text-stone-600">{t("leaseDesk.netFinanced")}</dt><dd className="font-mono">{formatMoney(preview.netFinancedAmount)}</dd>
            <dt className="text-stone-600">{t("leaseDesk.totalValue")}</dt><dd className="font-mono">{formatMoney(preview.totalLeaseValue)}</dd>
            <dt className="text-stone-600">{t("leaseDesk.rental")}</dt><dd className="font-mono font-semibold">{formatMoney(preview.rentalAmount)}</dd>
            <dt className="text-stone-600">{t("leaseDesk.buyout")}</dt><dd className="font-mono">{formatMoney(preview.buyoutResidualAmount)}</dd>
          </dl>
        )}
        {error && <p role="alert" className="rounded-md bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
        {done && <p role="status" className="rounded-md bg-emerald-50 p-2 text-sm text-emerald-800">{t("leaseDesk.submitted", { no: done.leaseNumber })} <Link href={`/leases/${done.id}`} className="underline">{t("loanDesk.detail")}</Link></p>}
        <div className="flex justify-end">
          <button type="button" onClick={() => void submit()} disabled={busy || !member} className="min-h-11 rounded-md bg-blue-900 px-5 font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{busy ? t("common.loading") : t("leaseDesk.submit")}</button>
        </div>
      </section>
    </main>
  );
}
