import { NextResponse } from "next/server";
import { errorResponse, requireSession } from "@/lib/http";
import { HttpError } from "@/lib/rbac";
import { JOB_KEYS, JOB_RUN_ROLES, runJob, type JobKey } from "@/modules/jobs/service";

/** POST /api/jobs/[job]/run — manual catch-up trigger (Manager / Super Admin). Always runs for today. */
export async function POST(_req: Request, { params }: { params: Promise<{ job: string }> }) {
  try {
    const user = await requireSession(JOB_RUN_ROLES, { mutating: true });
    const { job } = await params;
    if (!(JOB_KEYS as readonly string[]).includes(job)) throw new HttpError(404, "UNKNOWN_JOB", `No job named ${job}.`);
    return NextResponse.json(await runJob(job as JobKey, { actor: user, trigger: "MANUAL" }));
  } catch (err) {
    return errorResponse(err);
  }
}
