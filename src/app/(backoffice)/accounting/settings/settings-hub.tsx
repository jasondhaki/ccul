"use client";

import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { normalizeBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";

const EXPORTS = ["members", "schemes", "loans"] as const;

export function SettingsHub({ canBackup, defaultMonth }: { canBackup: boolean; defaultMonth: string }) {
  const { t } = useLanguage();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [monthText, setMonthText] = useState(`${defaultMonth.slice(5)}-${defaultMonth.slice(0, 4)}`);
  const month = (() => {
    const mm = /^(\d{2})-(\d{4})$/.exec(normalizeBengaliDigits(monthText.trim()));
    return mm ? `${mm[2]}-${mm[1]}` : null;
  })();

  const backup = async () => {
    setState("busy");
    setError(null);
    try {
      const res = await fetch("/api/backups", { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? res.statusText);
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "cmccul-backup.sql.gz.enc";
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: name });
      a.click();
      URL.revokeObjectURL(url);
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState("idle");
    }
  };

  const card = "space-y-3 rounded-lg border border-stone-300 bg-white p-4";
  const btn = "inline-flex min-h-10 items-center rounded-md border border-stone-400 px-3 text-sm hover:bg-stone-100";
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-xl font-semibold text-blue-900">{t("settingsHub.title")}</h1>

      <section className={card}>
        <h2 className="font-semibold">💾 {t("settingsHub.backupTitle")}</h2>
        <p className="text-sm text-stone-700">{t("settingsHub.backupHelp")}</p>
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">{t("settingsHub.backupKeyWarning")}</p>
        {canBackup ? (
          <button type="button" onClick={() => void backup()} disabled={state === "busy"} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
            {state === "busy" ? t("settingsHub.backingUp") : `💾 ${t("settingsHub.backupBtn")}`}
          </button>
        ) : (
          <p className="text-sm text-stone-500">{t("settingsHub.superAdminOnly")}</p>
        )}
        {state === "done" && <p role="status" className="text-sm text-emerald-700">✓ {t("settingsHub.backupDone")}</p>}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      </section>

      <section className={card}>
        <h2 className="font-semibold">📗 {t("settingsHub.exportsTitle")}</h2>
        <ul className="space-y-2">
          {EXPORTS.map((k) => (
            <li key={k} className="flex items-center justify-between gap-2">
              <span className="text-sm">{t(`settingsHub.${k}` as TranslationKey)}</span>
              <a href={`/api/exports/${k}`} className={btn} download>⬇ {t("settingsHub.download")}</a>
            </li>
          ))}
          <li className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm">{t("settingsHub.ledger")}</span>
            <span className="flex items-center gap-2">
              <label className="text-sm">{t("settingsHub.month")}
                <input value={monthText} onChange={(e) => setMonthText(e.target.value)} placeholder="MM-YYYY" inputMode="numeric" className="ml-2 w-24 rounded border border-stone-400 px-2 py-1 font-mono" />
              </label>
              {month ? <a href={`/api/exports/ledger?month=${month}`} className={btn} download>⬇ {t("settingsHub.download")}</a> : <span className={`${btn} opacity-50`}>⬇ {t("settingsHub.download")}</span>}
            </span>
          </li>
        </ul>
      </section>

      <section className={card}>
        <h2 className="font-semibold">⚙ {t("settingsHub.other")}</h2>
        <nav className="flex flex-wrap gap-2">
          <Link href="/accounting" className={btn}>📊 {t("finStatements.title")}</Link>
          <Link href="/collections/field-sheet" className={btn}>📋 {t("settingsHub.fieldSheet")}</Link>
          <Link href="/accounting/settings/staff" className={btn}>{t("nav.staff")}</Link>
          <Link href="/accounting/settings/areas" className={btn}>🗺</Link>
          <Link href="/accounting/settings/jobs" className={btn}>⏱ {t("jobs.title")}</Link>
          <Link href="/accounting/credentials-vault" className={btn}>🔐 {t("nav.credentialsVault")}</Link>
        </nav>
      </section>
    </main>
  );
}
