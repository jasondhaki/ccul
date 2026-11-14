"use client";

import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { MemberPicker, type PickedMember } from "@/components/member-picker";
import { formatDateBd, parseDateBd, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { addMonths, isoDate, termMaturity, validateCessChildAge } from "@/lib/interest-calculator";

interface Product {
  id: string;
  productCode: string;
  nameEn: string;
  nameBn: string;
  schemeType: "MONTHLY_SAVINGS_SCHEME" | "CHILD_EDUCATION_SAVINGS";
  calculationMode: "EXACT_COMPOUND_FORMULA" | "BYLAW_SLAB_LOOKUP";
  totalInstallments: number;
  monthlyInstallment: string;
  annualInterestRate: string;
  maturityBonusAmount: string;
  guaranteedMaturityAmt: string;
}

export function OpenSchemeForm({ products, title }: { products: Product[]; title: TranslationKey }) {
  const { t, locale, formatMoney } = useLanguage();
  const [member, setMember] = useState<PickedMember | null>(null);
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [startText, setStartText] = useState(() => formatDateBd(new Date()));
  const [childName, setChildName] = useState("");
  const [childDob, setChildDob] = useState("");
  const [doc, setDoc] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ accountNumber: string; memberNumber: string } | null>(null);

  const product = products.find((p) => p.id === productId);
  const cess = product?.schemeType === "CHILD_EDUCATION_SAVINGS";
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  let start: Date | null = null;
  try {
    start = parseDateBd(startText);
  } catch {
    start = null;
  }
  const maturity = product
    ? termMaturity({
        calculationMode: product.calculationMode, monthlyInstallment: product.monthlyInstallment, totalInstallments: product.totalInstallments,
        annualRatePercent: product.annualInterestRate, maturityBonusAmount: product.maturityBonusAmount, guaranteedMaturityAmt: product.guaranteedMaturityAmt,
      }).maturityAmount.toFixed(2)
    : null;

  const errText = (code?: string) => {
    const key = `schemes.errors.${code ?? ""}` as TranslationKey;
    const msg = t(key);
    return msg === key ? t("schemes.errors.generic") : msg;
  };

  const submit = async () => {
    setError(null);
    if (!member || !product) return setError(t("validation.required"));
    if (!start) return setError(t("validation.invalidDate"));
    if (cess) {
      if (!childName.trim()) return setError(errText("CHILD_REQUIRED"));
      let dob: Date;
      try {
        dob = parseDateBd(childDob);
      } catch {
        return setError(t("validation.invalidDate"));
      }
      if (!validateCessChildAge(dob, start).ok) return setError(errText("CESS_CHILD_AGE"));
      if (!doc) return setError(errText("CESS_DOCUMENT_REQUIRED"));
    }
    const form = new FormData();
    form.set("data", JSON.stringify({ memberId: member.id, productConfigId: product.id, startDate: isoDate(start), ...(cess ? { childFullName: childName.trim(), childDateOfBirth: childDob.trim() } : {}) }));
    if (cess && doc) form.set("document", doc);
    setBusy(true);
    try {
      const res = await fetch("/api/savings/term-deposits", { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setError(errText(body.error));
      setOpened({ accountNumber: body.accountNumber, memberNumber: body.memberNumber });
      setChildName("");
      setChildDob("");
      setDoc(null);
    } catch {
      setError(t("schemes.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const field = "mt-1 w-full rounded border border-stone-400 bg-white px-3 py-2";
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="text-xl font-semibold text-blue-900">{t(title)}</h1>
      <section className="space-y-4 rounded-lg border border-stone-300 bg-white p-5">
        <div className="text-sm">
          <span className="mb-1 block">{t("schemes.member")}</span>
          <MemberPicker value={member} onChange={(m) => { setMember(m); setOpened(null); }} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            {t("schemes.product")}
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className={field}>
              {products.map((p) => <option key={p.id} value={p.id}>{locale === "bn" ? p.nameBn : p.nameEn}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            {t("schemes.startDate")} (DD-MM-YYYY)
            <input value={startText} onChange={(e) => setStartText(e.target.value)} inputMode="numeric" className={`${field} font-mono`} />
          </label>
        </div>

        {product && maturity && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md bg-stone-50 p-3 text-sm sm:grid-cols-4">
            <dt className="text-stone-600">{t("schemes.installment")}</dt><dd className="font-mono">{formatMoney(product.monthlyInstallment)}</dd>
            <dt className="text-stone-600">{t("schemes.installments")}</dt><dd className="font-mono">{d(String(product.totalInstallments))}</dd>
            <dt className="text-stone-600">{t("schemes.maturity")}</dt><dd className="font-mono font-semibold text-emerald-700">{formatMoney(maturity)}</dd>
            <dt className="text-stone-600">{t("schemes.maturityDate")}</dt><dd className="font-mono">{start ? formatDateBd(addMonths(start, product.totalInstallments), locale) : "—"}</dd>
          </dl>
        )}

        {cess && (
          <div className="grid gap-4 rounded-md border border-amber-200 bg-amber-50/50 p-3 sm:grid-cols-2">
            <label className="block text-sm">
              {t("schemes.childName")}
              <input value={childName} onChange={(e) => setChildName(e.target.value)} maxLength={120} className={field} />
            </label>
            <label className="block text-sm">
              {t("schemes.childDob")} (DD-MM-YYYY)
              <input value={childDob} onChange={(e) => setChildDob(e.target.value)} inputMode="numeric" className={`${field} font-mono`} />
            </label>
            <label className="block text-sm sm:col-span-2">
              {t("schemes.document")}
              <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setDoc(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" />
            </label>
          </div>
        )}

        {error && <p role="alert" className="rounded-md bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
        {opened && (
          <p role="status" className="rounded-md bg-emerald-50 p-2 text-sm text-emerald-800">
            {t("schemes.opened", { no: opened.accountNumber })}{" "}
            <Link href={`/collections/new?member=${encodeURIComponent(opened.memberNumber)}`} className="underline">{t("schemes.collectNext")}</Link>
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
