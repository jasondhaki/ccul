import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { BATCH_VERIFY_ROLES, verifyBatch, verifyBatchSchema } from "@/modules/collections/batches";

/** POST /api/collections/batches/[batchId]/verify — Manager flags a DISCREPANCY or atomically posts the batch to the ledger. */
export async function POST(req: Request, { params }: { params: Promise<{ batchId: string }> }) {
  try {
    const user = await requireSession(BATCH_VERIFY_ROLES, { mutating: true });
    const { batchId } = await params;
    const input = verifyBatchSchema.parse(await readJson(req));
    return NextResponse.json(await verifyBatch(user, batchId.slice(0, 64), input, await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
