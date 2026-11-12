"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";

type JobKey = "EOD_SAVINGS_SNAPSHOT" | "LATE_FEE_ASSESSMENT" | "DEFAULTER_DETECTION" | "BIANNUAL_INTEREST_DRAFT";
const JOBS: JobKey[] = ["EOD_SAVINGS_SNAPSHOT", "LATE_FEE_ASSESSMENT", "DEFAULTER_DETECTION", "BIANNUAL_INTEREST_DRAFT"];

interface RunResult { ok: boolean; trigger: string; asOf: string; durationMs: number; summary?: Record<string, unknown>; error?: string }
interface LastRun { job: JobKey; at: string; by: string; result: RunResult }

function SummaryLine({ r }: { r: RunResult }) {
  const { t, locale } = useLanguage();
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  if (!r.ok) return <p className="text-sm text-red-700">{t("jobs.failed")}: {r.error}</p>;
  const entries = Object.entries(r.summary ?? {}).filter(([k, v]) => k !== "accounts" && (typeof v === "string" || typeof v === "number"));
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-700">
      {entries.map(([k, v]) => {
        const key = `jobs.fields.${k}` as TranslationKey;
        const label = t(key);
        return (
          <div key={k} className="flex gap-1">
            <dt className="text-stone-500">{label === key ? k : label}:</dt>
            <dd className="font-mono tabular-nums">{d(String(k === "skipped" ? t(`jobs.skipped.${String(v)}` as TranslationKey) : v))}</dd>
          </div>
        );
      })}
    </dl>
  );
}

export function JobRunner({ lastRuns }: { lastRuns: LastRun[] }) {
  const { t, formatDate } = useLanguage();
  const router = useRouter();
  const [busy, setBusy] = useState<JobKey | null>(null);
  const [results, setResults] = useState<Partial<Record<JobKey, RunResult>>>({});
  const [error, setError] = useState<string | null>(null);
  const last = new Map(lastRuns.map((r) => [r.job, r]));

  const run = async (job: JobKey) => {
    setBusy(job);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${job}/run`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.message ?? t("jobs.failed"));
        return;
      }
      setResults((r) => ({ ...r, [job]: body as RunResult }));
      router.refresh();
    } catch {
      setError(t("jobs.failed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold text-blue-900">{t("jobs.title")}</h1>
        <p className="text-sm text-stone-600">{t("jobs.intro")}</p>
      </header>
      {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <ul className="space-y-3">
        {JOBS.map((job) => {
          const prev = last.get(job);
          const fresh = results[job];
          return (
            <li key={job} className="space-y-2 rounded-md border bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{t(`jobs.names.${job}`)}</h2>
                  <p className="text-sm text-stone-600">{t(`jobs.schedules.${job}`)}</p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => run(job)}
                  className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {busy === job ? t("jobs.running") : t("jobs.runNow")}
                </button>
              </div>
              {fresh ? (
                <SummaryLine r={fresh} />
              ) : prev ? (
                <div className="space-y-1">
                  <p className="text-xs text-stone-500">{t("jobs.lastRun", { date: formatDate(prev.at), by: prev.by, trigger: t(`jobs.triggers.${prev.result.trigger}` as TranslationKey) })}</p>
                  <SummaryLine r={prev.result} />
                </div>
              ) : (
                <p className="text-xs text-stone-500">{t("jobs.neverRun")}</p>
              )}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
