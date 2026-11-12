import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { HttpError } from "@/lib/rbac";
import { BATCH_VERIFY_ROLES, BATCH_VIEW_ROLES, EXCESS_GL, getBatchForReview, listBatchesForReview, SHORTAGE_GL } from "@/modules/collections/batches";
import { BatchDesk } from "./batch-desk";
import { BatchListPane } from "./batch-list-pane";

export const metadata = { title: "Field Batch Reconciliation — CMCCUL" };

export default async function BatchesPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!(BATCH_VIEW_ROLES as readonly string[]).includes(user.role)) {
    return (
      <main className="p-6">
        <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800">
          <T k="common.forbidden" />
        </p>
      </main>
    );
  }
  const { id } = await searchParams;
  const [rows, selected] = await Promise.all([
    listBatchesForReview(),
    id ? getBatchForReview(id.slice(0, 64)).catch((err: unknown) => (err instanceof HttpError && err.statusCode === 404 ? null : Promise.reject(err))) : null,
  ]);
  const canVerify = (BATCH_VERIFY_ROLES as readonly string[]).includes(user.role);
  return (
    <main className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-blue-900">
          <T k="batchDesk.title" />
        </h1>
        <Link href="/collections/scroll" className="text-sm text-blue-800 underline">
          <T k="nav.dailyScroll" />
        </Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <BatchListPane rows={rows} selectedId={selected?.id ?? null} />
        {selected ? (
          <BatchDesk key={`${selected.id}:${selected.status}`} batch={selected} canVerify={canVerify} varianceGl={{ shortage: SHORTAGE_GL, excess: EXCESS_GL }} />
        ) : (
          <p className="rounded-md border p-6 text-stone-600">
            <T k="batchDesk.selectBatch" />
          </p>
        )}
      </div>
    </main>
  );
}
