/** Next.js server start hook: boots the cron scheduler on the Node.js runtime only (never during `next build`). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startScheduler } = await import("@/jobs/scheduler");
  startScheduler();
}
