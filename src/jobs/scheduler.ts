/**
 * Cron orchestrator (docs/workflows_and_api_specification.md §6), Asia/Dhaka time.
 * The 11th-of-month jobs fire daily from the 11th: each run no-ops while the holiday-shifted grace
 * window is still open, so a Friday/holiday 10th defers them to the day after the extended grace day,
 * and a missed night is caught up by the next run. All jobs are idempotent.
 */
import cron from "node-cron";
import { createEncryptedBackup } from "@/lib/backup";
import { runJob, type JobKey } from "@/modules/jobs/service";

const SCHEDULE: { expr: string; job: JobKey }[] = [
  { expr: "55 23 * * *", job: "EOD_SAVINGS_SNAPSHOT" },
  { expr: "5 0 11-31 * *", job: "LATE_FEE_ASSESSMENT" },
  { expr: "0 9 11-31 * *", job: "DEFAULTER_DETECTION" },
  { expr: "0 18 30 6 *", job: "BIANNUAL_INTEREST_DRAFT" },
  { expr: "0 18 31 12 *", job: "BIANNUAL_INTEREST_DRAFT" },
];

const g = globalThis as { __cmcculScheduler?: boolean };

function fire(job: JobKey, trigger: "SCHEDULED" | "STARTUP") {
  runJob(job, { trigger }).catch((err) => console.error(`[scheduler] ${job} (${trigger}) failed`, err));
}

export function startScheduler() {
  if (g.__cmcculScheduler) return; // dev HMR / repeated register() calls
  g.__cmcculScheduler = true;
  SCHEDULE.forEach(({ expr, job }, i) => cron.schedule(expr, () => fire(job, "SCHEDULED"), { timezone: "Asia/Dhaka", name: `${job}-${i}`, noOverlap: true }));
  cron.schedule("59 23 * * *", () => {
    createEncryptedBackup().then((r) => console.info(`[scheduler] backup ${r.fileName} (${r.bytes} bytes)`)).catch((err) => console.error("[scheduler] encrypted backup failed", err));
  }, { timezone: "Asia/Dhaka", name: "ENCRYPTED_BACKUP", noOverlap: true });
  // Self-healing: backfill any savings snapshots missed while the server was down.
  fire("EOD_SAVINGS_SNAPSHOT", "STARTUP");
  console.info(`[scheduler] ${SCHEDULE.length} cron jobs registered (Asia/Dhaka)`);
}
