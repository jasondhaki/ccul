"use client";

import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { LanguageToggle } from "@/components/language-toggle";
import { amountInWords } from "@/lib/number-to-words";
import { parseAmountInput } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";

const NAV: TranslationKey[] = ["nav.home", "nav.collections", "nav.vouchers", "nav.members", "nav.savings", "nav.loans", "nav.accounting"];

export default function Home() {
  const { t, locale, formatMoney, formatDate } = useLanguage();
  const [amount, setAmount] = useState("3240");
  let parsed: ReturnType<typeof parseAmountInput> | null = null;
  try {
    parsed = parseAmountInput(amount);
  } catch {
    parsed = null;
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <header className="flex items-start justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-xl font-semibold text-blue-900">{t("org.name")}</h1>
          <p className="text-sm text-stone-600">{t("org.address")}</p>
          <p className="text-sm text-stone-600">
            {t("org.phone", { phone: locale === "bn" ? "০১৭৩১৪০২৭৭৭" : "01731402777" })} ·{" "}
            {t("org.registration", { regNo: "164/2001", amendedRegNo: "69/2010" })}
          </p>
        </div>
        <LanguageToggle />
      </header>

      <nav>
        <ol className="grid gap-2 sm:grid-cols-2">
          {NAV.map((key) => (
            <li key={key} className="rounded-md border px-4 py-3">{t(key)}</li>
          ))}
        </ol>
      </nav>

      <section className="space-y-2 rounded-md border bg-[#FFFDF9] p-4">
        <label className="block text-sm font-medium" htmlFor="amount">{t("receipt.taka")}</label>
        <input
          id="amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          className="money w-48 rounded border px-3 py-2 font-mono"
        />
        <p className="money text-left font-mono text-lg">{parsed ? formatMoney(parsed) : t("validation.invalidAmount")}</p>
        {parsed && !parsed.isNegative() && (
          <p className="text-sm text-stone-700">{t("receipt.inWords")}: {amountInWords(parsed)[locale]}</p>
        )}
        <p className="text-sm text-stone-500">{t("receipt.date")}: {formatDate(new Date())}</p>
      </section>
    </main>
  );
}
