import { NextResponse } from "next/server";
import { errorResponse, requireSession } from "@/lib/http";
import { getLoanMemberContext, LOAN_APPLY_ROLES } from "@/modules/loans/service";

/** GET /api/loans/member?no=1042 — pledge capacity and eligible collateral (borrower or guarantor). */
export async function GET(req: Request) {
  try {
    const user = await requireSession(LOAN_APPLY_ROLES);
    return NextResponse.json(await getLoanMemberContext(user, new URL(req.url).searchParams.get("no")?.slice(0, 40) ?? ""));
  } catch (err) {
    return errorResponse(err);
  }
}
