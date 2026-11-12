"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { LOCALE_COOKIE, translate, type Locale, type TranslationKey, type TranslationParams } from "@/lib/i18n";
import { formatBdt, formatDateBd } from "@/lib/formatters";
import type { MoneyInput } from "@/lib/money";
import { savePreferredLanguage } from "@/app/actions/preferences";

interface LanguageContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  formatMoney: (amount: MoneyInput, opts?: { symbol?: boolean }) => string;
  formatDate: (date: Date | string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

/**
 * Holds the active locale above every page. Switching only changes context values,
 * so forms below are never remounted and React Hook Form state survives the toggle.
 */
export function LanguageProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next;
    // Signed-in staff: remember the choice on their account too (no-op on the login page).
    void savePreferredLanguage(next).catch(() => undefined);
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, params) => translate(locale, key, params),
      formatMoney: (amount, opts) => formatBdt(amount, locale, opts),
      formatDate: (date) => formatDateBd(date, locale),
    }),
    [locale, setLocale],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLanguage must be used inside <LanguageProvider>");
  return ctx;
}
