import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, requireSession } from "@/lib/http";
import { FIELD_ROLES, submitBatch } from "@/modules/collections/field";

/** POST /api/collections/batches/[batchId]/submit — Field Officer hands the batch to the manager (OPEN → SUBMITTED). */
export async function POST(_req: Request, { params }: { params: Promise<{ batchId: string }> }) {
  try {
    const user = await requireSession(FIELD_ROLES, { mutating: true });
    const { batchId } = await params;
    return NextResponse.json(await submitBatch(user, batchId.slice(0, 64), await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
