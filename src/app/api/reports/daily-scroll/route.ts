import { NextResponse } from "next/server";
import { errorResponse, requireSession } from "@/lib/http";
import { businessToday, toDateOnly } from "@/lib/interest-calculator";
import { HttpError } from "@/lib/rbac";
import { getDailyScroll } from "@/modules/collections/queries";


/** GET /api/reports/daily-scroll?date=YYYY-MM-DD */
export async function GET(req: Request) {
  try {
    const user = await requireSession(["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "TELLER", "AUDITOR"]);
    const raw = new URL(req.url).searchParams.get("date");
    if (raw && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new HttpError(400, "INVALID_DATE", "Use YYYY-MM-DD.");
    return NextResponse.json(await getDailyScroll(user, raw ? toDateOnly(raw) : businessToday()));
  } catch (err) {
    return errorResponse(err);
  }
}
