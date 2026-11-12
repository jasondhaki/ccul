import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, NO_STORE, readJson, requireSession } from "@/lib/http";
import { toDateOnly } from "@/lib/interest-calculator";
import { HttpError } from "@/lib/rbac";
import { closeFinancialYear, previewYearEndClose, YEAR_END_ROLES, yearEndCloseSchema } from "@/modules/accounting/statements";

/** GET ?date=YYYY-MM-DD — dry-run surplus allocation for the wizard. */
export async function GET(req: Request) {
  try {
    await requireSession(YEAR_END_ROLES);
    const date = new URL(req.url).searchParams.get("date") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "INVALID_DATE", "date must be YYYY-MM-DD.");
    return NextResponse.json(await previewYearEndClose(toDateOnly(date)), { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST { closingDate, pin } — posts the YEAR_END_CLOSING journal and locks the period. */
export async function POST(req: Request) {
  try {
    const user = await requireSession(YEAR_END_ROLES, { mutating: true });
    const input = yearEndCloseSchema.parse(await readJson(req));
    return NextResponse.json(await closeFinancialYear(user, input, await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
