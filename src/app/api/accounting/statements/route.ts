import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, requireSession } from "@/lib/http";
import { loadStatement, STATEMENT_ROLES } from "@/modules/accounting/statements";

/** GET /api/accounting/statements?statement=trial-balance&from=YYYY-MM-DD&to=YYYY-MM-DD */
export async function GET(req: Request) {
  try {
    await requireSession(STATEMENT_ROLES);
    const q = new URL(req.url).searchParams;
    return NextResponse.json(await loadStatement(q.get("statement") ?? "trial-balance", q.get("from"), q.get("to"), q.get("accounts")), { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}
