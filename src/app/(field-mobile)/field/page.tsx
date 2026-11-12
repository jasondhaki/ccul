"use client";

import { useLanguage } from "@/components/language-provider";
import type { TranslationKey } from "@/lib/i18n";

const TABS: TranslationKey[] = ["fieldNav.dueList", "fieldNav.search", "fieldNav.myBatch", "fieldNav.profile"];

// Field Officer landing. The working due-list / collect / batch screens arrive in Phase 6.1.
export default function FieldHome() {
  const { t } = useLanguage();
  return (
    <main className="space-y-3 p-4">
      {TABS.map((key) => (
        <div key={key} className="flex min-h-12 items-center rounded-md border px-4 text-base">{t(key)}</div>
      ))}
    </main>
  );
}
