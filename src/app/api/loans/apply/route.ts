import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { applyForLoan, applyLoanSchema, LOAN_APPLY_ROLES } from "@/modules/loans/service";

export async function POST(req: Request) {
  try {
    const user = await requireSession(LOAN_APPLY_ROLES, { mutating: true });
    return NextResponse.json(await applyForLoan(user, applyLoanSchema.parse(await readJson(req)), await getRequestMeta()), { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
