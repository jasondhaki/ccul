import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { disburseLoan, disburseSchema, LOAN_APPROVE_ROLES } from "@/modules/loans/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(LOAN_APPROVE_ROLES, { mutating: true });
    const result = await disburseLoan(user, (await params).id, disburseSchema.parse(await readJson(req)), await getRequestMeta());
    return NextResponse.json(result, { status: result.replay ? 200 : 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
