import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { correctReceipt, correctReceiptSchema, REVERSAL_ROLES } from "@/modules/collections/service";

/** PIN-gated edit of a posted receipt: reverses it and posts the corrected receipt atomically. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(REVERSAL_ROLES, { mutating: true });
    const input = correctReceiptSchema.parse(await readJson(req));
    return NextResponse.json(await correctReceipt(user, (await params).id, input, await getRequestMeta()), { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
