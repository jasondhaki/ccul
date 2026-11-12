import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { reverseReceipt, reverseReceiptSchema, REVERSAL_ROLES } from "@/modules/collections/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(REVERSAL_ROLES, { mutating: true });
    const input = reverseReceiptSchema.parse(await readJson(req));
    return NextResponse.json(await reverseReceipt(user, (await params).id, input, await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
