"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLanguage } from "@/components/language-provider";
import type { TranslationKey } from "@/lib/i18n";

const TABS: { href: string; icon: string; key: TranslationKey }[] = [
  { href: "/field/due-list", icon: "📋", key: "fieldNav.dueList" },
  { href: "/field/due-list?search=1", icon: "🔍", key: "fieldNav.search" },
  { href: "/field/my-batch", icon: "📦", key: "fieldNav.myBatch" },
  { href: "/field/profile", icon: "👤", key: "fieldNav.profile" },
];

/** Fixed 64px thumb-zone bottom bar (docs/ui_ux_and_views_specification.md §1.2). */
export function FieldNav() {
  const { t } = useLanguage();
  const path = usePathname();
  const search = useSearchParams().get("search") === "1";
  const active = (href: string) => {
    const [p, q] = href.split("?");
    return path === p && search === !!q;
  };
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t bg-white print:hidden">
      <ul className="mx-auto grid h-16 max-w-md grid-cols-4">
        {TABS.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={active(tab.href) ? "page" : undefined}
              className={`flex h-16 flex-col items-center justify-center text-xs ${active(tab.href) ? "font-semibold text-blue-800" : "text-gray-600"}`}
            >
              <span aria-hidden className="text-xl">{tab.icon}</span>
              {t(tab.key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
