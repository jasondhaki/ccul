import en from "../../locales/en.json";
import bn from "../../locales/bn.json";
import { toBengaliDigits, type Lang } from "@/lib/formatters";

export type Locale = Lang;
export const LOCALES: readonly Locale[] = ["en", "bn"];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "NEXT_LOCALE";

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type TranslationKey = Leaves<typeof en>;
export type TranslationParams = Record<string, string | number>;

const dictionaries: Record<Locale, unknown> = { en, bn };

export function parseLocale(value: string | undefined | null): Locale {
  return value === "bn" || value === "en" ? value : DEFAULT_LOCALE;
}

function lookup(dict: unknown, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

/** Resolves a dotted key, falling back to English, then to the key itself. `{name}` params are interpolated. */
export function translate(locale: Locale, key: TranslationKey, params?: TranslationParams): string {
  const template = lookup(dictionaries[locale], key) ?? lookup(dictionaries.en, key) ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    // Bengali UI shows numeric params in Bengali digits.
    return locale === "bn" && typeof value === "number" ? toBengaliDigits(String(value)) : String(value);
  });
}
