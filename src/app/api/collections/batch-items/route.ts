import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { FIELD_ROLES, stageBatchItem, stageItemSchema } from "@/modules/collections/field";

/** POST /api/collections/batch-items — Field Officer stages a collection (Stage 1; no ledger impact). */
export async function POST(req: Request) {
  try {
    const user = await requireSession(FIELD_ROLES, { mutating: true });
    const input = stageItemSchema.parse(await readJson(req));
    const { item, replay } = await stageBatchItem(user, input, await getRequestMeta());
    return NextResponse.json(item, { status: replay ? 200 : 201, headers: replay ? { "X-Idempotent-Replay": "true" } : undefined });
  } catch (err) {
    return errorResponse(err);
  }
}
