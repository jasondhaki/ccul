import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { LOAN_APPROVE_ROLES, lppfClaim, lppfClaimSchema } from "@/modules/loans/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(LOAN_APPROVE_ROLES, { mutating: true });
    return NextResponse.json(await lppfClaim(user, (await params).id, lppfClaimSchema.parse(await readJson(req)), await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
