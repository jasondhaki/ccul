import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { JOB_RUN_ROLES, lastJobRuns } from "@/modules/jobs/service";
import { JobRunner } from "./job-runner";

export const metadata = { title: "Scheduled Jobs — CMCCUL" };

export default async function JobsPage() {
  const user = await getSessionUser();
  if (!user || !(JOB_RUN_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  return <JobRunner lastRuns={JSON.parse(JSON.stringify(await lastJobRuns()))} />;
}
