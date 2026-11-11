"use client";

import { useLanguage } from "@/components/language-provider";
import type { Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const OPTIONS: { value: Locale; label: string }[] = [
  { value: "en", label: "EN" },
  { value: "bn", label: "বাংলা" },
];

/** Segmented `[ EN | বাংলা ]` pill for the global top bar. */
export function LanguageToggle({ className }: { className?: string }) {
  const { locale, setLocale, t } = useLanguage();
  return (
    <div role="group" aria-label={t("header.language")} className={cn("inline-flex rounded-full border border-blue-800 p-0.5", className)}>
      {OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          aria-pressed={locale === opt.value}
          onClick={() => setLocale(opt.value)}
          className={cn(
            "min-w-14 rounded-full px-3 py-1 text-sm font-medium transition-colors",
            locale === opt.value ? "bg-blue-900 text-white" : "text-blue-900 hover:bg-blue-50",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
