"use client";

import { useLanguage } from "@/components/language-provider";
import type { TranslationKey, TranslationParams } from "@/lib/i18n";

/** Translated text for use inside Server Components (follows the live language toggle). */
export function T({ k, params }: { k: TranslationKey; params?: TranslationParams }) {
  return <>{useLanguage().t(k, params)}</>;
}
