"use client";

import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { normalizeBengaliDigits } from "@/lib/formatters";

export interface PickedMember {
  id: string;
  memberNumber: string;
  fullNameEn: string;
  fullNameBn: string;
  status: string;
}

/** Finds a member via the scoped omni-search endpoint; Enter picks an exact member-number hit. */
export function MemberPicker({ value, onChange }: { value: PickedMember | null; onChange: (m: PickedMember | null) => void }) {
  const { t, locale } = useLanguage();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PickedMember[]>([]);
  const [none, setNone] = useState(false);

  const search = async () => {
    const term = normalizeBengaliDigits(q).trim();
    if (!term) return;
    const res = await fetch(`/api/members/lookup?q=${encodeURIComponent(term)}`, { cache: "no-store" });
    const list = res.ok ? ((await res.json()).members as PickedMember[]) : [];
    const exact = list.find((m) => m.memberNumber.toUpperCase() === term.toUpperCase());
    setNone(list.length === 0);
    if (exact) {
      onChange(exact);
      setHits([]);
    } else setHits(list);
  };

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded border border-blue-200 bg-blue-50 px-3 py-2">
        <span><span className="font-mono font-semibold">{value.memberNumber}</span> · {locale === "bn" ? value.fullNameBn : value.fullNameEn}</span>
        <button type="button" onClick={() => onChange(null)} className="text-sm text-blue-800 underline">{t("actions.edit")}</button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(); } }}
          placeholder={t("schemes.memberPlaceholder")} aria-label={t("schemes.member")} className="w-full rounded border border-stone-400 px-3 py-2" />
        <button type="button" onClick={() => void search()} className="rounded-md border border-stone-400 px-4 text-sm hover:bg-stone-100">{t("actions.search")}</button>
      </div>
      {none && <p className="text-sm text-stone-600">{t("common.noResults")}</p>}
      {hits.length > 0 && (
        <ul className="divide-y rounded border border-stone-200">
          {hits.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => { onChange(m); setHits([]); }} className="w-full px-3 py-2 text-left text-sm hover:bg-stone-50">
                <span className="font-mono">{m.memberNumber}</span> · {locale === "bn" ? m.fullNameBn : m.fullNameEn}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
