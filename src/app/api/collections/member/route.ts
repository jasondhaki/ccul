import { NextResponse } from "next/server";
import { errorResponse, requireSession } from "@/lib/http";
import { RECEIPT_ROLES } from "@/modules/collections/service";
import { getTerminalContext } from "@/modules/collections/queries";

/** GET /api/collections/member?no=1042 (or ?id=) — terminal pre-fill: member, summary, per-code options & dues. */
export async function GET(req: Request) {
  try {
    const user = await requireSession(RECEIPT_ROLES);
    const url = new URL(req.url);
    const no = url.searchParams.get("no")?.slice(0, 40);
    const id = url.searchParams.get("id")?.slice(0, 64);
    return NextResponse.json(await getTerminalContext(user, id ? { memberId: id } : { memberNumber: no ?? "" }));
  } catch (err) {
    return errorResponse(err);
  }
}
