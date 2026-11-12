import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { createReceipt, createReceiptSchema, RECEIPT_ROLES } from "@/modules/collections/service";

export async function POST(req: Request) {
  try {
    const user = await requireSession(RECEIPT_ROLES, { mutating: true });
    const input = createReceiptSchema.parse(await readJson(req));
    const { receipt, replay } = await createReceipt(user, input, await getRequestMeta());
    return NextResponse.json(receipt, { status: replay ? 200 : 201, headers: replay ? { "X-Idempotent-Replay": "true" } : undefined });
  } catch (err) {
    return errorResponse(err);
  }
}
