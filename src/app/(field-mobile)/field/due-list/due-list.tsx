"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { normalizeBengaliDigits, toBengaliDigits } from "@/lib/formatters";
import { money } from "@/lib/money";
import type { FieldDueRow } from "@/modules/collections/field";

export function DueList({ rows, searchMode }: { rows: FieldDueRow[]; searchMode: boolean }) {
  const { t, locale, formatMoney } = useLanguage();
  const bn = locale === "bn";
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = normalizeBengaliDigits(q).trim().toLowerCase();
    if (!needle) return searchMode ? rows : rows.filter((r) => money(r.totalDue).gt(0) || r.collectedToday !== "0.00");
    return rows.filter((r) => [r.memberNumber, r.fullNameEn, r.fullNameBn ?? "", r.mobileNumber].some((v) => v.toLowerCase().includes(needle)));
  }, [q, rows, searchMode]);

  return (
    <main className="space-y-3 p-3">
      <h1 className="text-lg font-semibold">{searchMode ? t("fieldNav.search") : t("field.dueListTitle")}</h1>
      <input
        type="search"
        inputMode="search"
        autoFocus={searchMode}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("field.searchPlaceholder")}
        aria-label={t("field.searchPlaceholder")}
        className="min-h-12 w-full rounded-md border px-3 text-base"
      />
      <p className="text-sm text-gray-600">{t("field.membersCount", { count: shown.length })}</p>
      <ul className="space-y-2">
        {shown.map((r) => {
          const collected = r.collectedToday !== "0.00";
          return (
            <li key={r.id}>
              <Link
                href={`/field/collect/${r.id}`}
                className={`block min-h-12 rounded-lg border p-3 active:bg-blue-50 ${collected ? "border-green-300 bg-green-50" : "bg-white"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-medium">{bn && r.fullNameBn ? r.fullNameBn : r.fullNameEn}</div>
                    <div className="text-sm text-gray-600">
                      #{bn ? toBengaliDigits(r.memberNumber) : r.memberNumber} · {bn ? toBengaliDigits(r.mobileNumber) : r.mobileNumber}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold">{money(r.totalDue).gt(0) ? formatMoney(r.totalDue) : <span className="text-sm text-gray-500">{t("field.nothingDue")}</span>}</div>
                    {r.isDefaulter && <span className="rounded bg-red-100 px-1.5 text-xs text-red-800">{t("status.DEFAULTER")}</span>}
                  </div>
                </div>
                {money(r.totalDue).gt(0) && (
                  <div className="mt-1 flex gap-3 text-xs text-gray-600">
                    {money(r.schemeDue).gt(0) && <span>{t("field.schemeDue")}: {formatMoney(r.schemeDue)}</span>}
                    {money(r.loanDue).gt(0) && <span>{t("field.loanDue")}: {formatMoney(r.loanDue)}</span>}
                  </div>
                )}
                {collected && <div className="mt-1 text-sm font-medium text-green-800">✓ {t("field.collectedToday", { amount: formatMoney(r.collectedToday) })}</div>}
              </Link>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className="py-8 text-center text-gray-500">{t("common.noResults")}</p>}
    </main>
  );
}
