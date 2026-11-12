import { NextResponse } from "next/server";
import { errorResponse, requireSession } from "@/lib/http";
import { getVoucherMemberContext, VOUCHER_ROLES } from "@/modules/vouchers/service";

/** GET /api/vouchers/member?no=1042 — withdrawable balances and payout quotes. */
export async function GET(req: Request) {
  try {
    const user = await requireSession(VOUCHER_ROLES);
    const no = new URL(req.url).searchParams.get("no")?.slice(0, 40) ?? "";
    return NextResponse.json(await getVoucherMemberContext(user, no));
  } catch (err) {
    return errorResponse(err);
  }
}
