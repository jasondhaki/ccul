"use client";

import type { Role } from "@prisma/client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/components/language-provider";
import type { TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Main back-office menu. Pages still enforce roles server-side; hiding only trims dead ends. */
const LINKS: { href: string; key: TranslationKey; roles?: Role[] }[] = [
  { href: "/", key: "menu.home" },
  { href: "/members", key: "menu.members" },
  { href: "/collections/new", key: "menu.receipt" },
  { href: "/collections/scroll", key: "menu.scroll" },
  { href: "/collections/batches", key: "menu.batches", roles: ["SUPER_ADMIN", "MANAGER"] },
  { href: "/vouchers", key: "menu.vouchers" },
  { href: "/savings", key: "menu.savings" },
  { href: "/loans", key: "menu.loans" },
  { href: "/leases", key: "menu.leases" },
  { href: "/accounting", key: "menu.statements", roles: ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "AUDITOR"] },
  { href: "/accounting/settings", key: "menu.settings", roles: ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "AUDITOR"] },
];

export function BackofficeNav({ role }: { role: Role }) {
  const { t } = useLanguage();
  const path = usePathname();
  // The most specific matching link is the active one (/accounting/settings beats /accounting).
  const active = LINKS.filter((l) => (l.href === "/" ? path === "/" : path === l.href || path.startsWith(`${l.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label={t("menu.label")} className="overflow-x-auto border-b border-stone-300 bg-white print:hidden">
      <ul className="mx-auto flex max-w-[1400px] gap-1 px-2">
        {LINKS.filter((l) => !l.roles || l.roles.includes(role)).map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={active === l.href ? "page" : undefined}
              className={cn(
                "block whitespace-nowrap border-b-2 px-3 py-2 text-sm",
                active === l.href ? "border-blue-900 font-semibold text-blue-900" : "border-transparent text-stone-700 hover:border-stone-300 hover:text-blue-900",
              )}
            >
              {t(l.key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
