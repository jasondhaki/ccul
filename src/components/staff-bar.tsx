"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { logoutAction } from "@/app/actions/auth";
import { useLanguage } from "@/components/language-provider";
import { LanguageToggle } from "@/components/language-toggle";
import { OmniSearch } from "@/components/omni-search";
import type { SessionUser } from "@/types/auth";

/** Top bar shared by both route groups: org, signed-in staff member, language toggle, logout. */
export function StaffBar({ user, search = false }: { user: Pick<SessionUser, "fullNameEn" | "fullNameBn" | "role">; search?: boolean }) {
  const { t, locale } = useLanguage();
  const name = locale === "bn" && user.fullNameBn ? user.fullNameBn : user.fullNameEn;
  const router = useRouter();
  // Back-office hotkeys: F2 new receipt, F4 new voucher, F8 enroll member (server pages enforce roles).
  useEffect(() => {
    if (!search) return;
    const routes: Record<string, string> = { F2: "/collections/new", F4: "/vouchers/new", F8: "/members/new" };
    const onKey = (e: KeyboardEvent) => {
      const to = routes[e.key];
      if (!to || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      router.push(to);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, search]);
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-blue-900 px-4 py-2 text-white print:hidden">
      <div className="flex items-center gap-4">
        <a href={user.role === "FIELD_OFFICER" ? "/field" : "/"} className="font-semibold">{t("org.shortName")}</a>
        {search && <OmniSearch />}
      </div>
      <div className="flex items-center gap-3">
        <span className="text-sm">
          {name} · <span className="text-blue-200">{t(`roles.${user.role}`)}</span>
        </span>
        <LanguageToggle className="border-white/40 bg-white" />
        <form action={logoutAction}>
          <button type="submit" className="min-h-9 rounded-md border border-white/40 px-3 text-sm hover:bg-white/10">
            {t("header.logout")}
          </button>
        </form>
      </div>
    </header>
  );
}
