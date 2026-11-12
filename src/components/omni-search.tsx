"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { toBengaliDigits } from "@/lib/formatters";
import { cn } from "@/lib/utils";

type Hit = { id: string; memberNumber: string; fullNameEn: string; fullNameBn: string; mobileNumber: string; churchName: string; status: string };

/** Global Ctrl+K member finder. Requests are debounced and stale responses are dropped. */
export function OmniSearch() {
  const { t, locale } = useLanguage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 0);
    else {
      setQ("");
      setHits([]);
    }
  }, [open]);

  useEffect(() => {
    if (!q.trim()) return setHits([]);
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/members/lookup?q=${encodeURIComponent(q)}`);
      if (!res.ok || id !== seq.current) return;
      const data = (await res.json()) as { members: Hit[] };
      setHits(data.members);
      setActive(0);
    }, 120);
    return () => clearTimeout(timer);
  }, [q]);

  function go(hit: Hit | undefined) {
    if (!hit) return;
    setOpen(false);
    router.push(`/members/${hit.id}`);
  }

  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="hidden min-h-9 min-w-64 items-center rounded-md bg-white/10 px-3 text-left text-sm text-blue-100 hover:bg-white/20 md:flex">
        🔍 {t("omni.open")}
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={t("omni.title")} className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24" onMouseDown={() => setOpen(false)}>
          <div className="w-full max-w-xl overflow-hidden rounded-lg bg-white text-stone-900 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
                else if (e.key === "Enter") { e.preventDefault(); go(hits[active]); }
              }}
              placeholder={t("header.omniSearch")}
              aria-label={t("omni.title")}
              className="w-full border-b px-4 py-3 text-base outline-none"
            />
            <ul role="listbox" className="max-h-80 overflow-y-auto">
              {q.trim() && hits.length === 0 && <li className="px-4 py-3 text-sm text-stone-500">{t("common.noResults")}</li>}
              {hits.map((h, i) => (
                <li key={h.id} role="option" aria-selected={i === active}>
                  <button type="button" onMouseEnter={() => setActive(i)} onClick={() => go(h)} className={cn("flex w-full items-center gap-3 px-4 py-2 text-left", i === active && "bg-blue-50")}>
                    <span className="w-16 text-right font-mono tabular-nums text-blue-900">{d(h.memberNumber)}</span>
                    <span className="flex-1">
                      <span className="block font-medium">{locale === "bn" ? h.fullNameBn : h.fullNameEn}</span>
                      <span className="block text-xs text-stone-600">{d(h.mobileNumber)} · {h.churchName}</span>
                    </span>
                    {h.status !== "ACTIVE" && <span className="text-xs text-red-700">{t(`status.${h.status as "ACTIVE"}`)}</span>}
                  </button>
                </li>
              ))}
            </ul>
            <p className="border-t bg-stone-50 px-4 py-1.5 text-xs text-stone-500">{t("omni.hint")}</p>
          </div>
        </div>
      )}
    </>
  );
}
