import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, requireSession } from "@/lib/http";
import { businessToday, toDateOnly } from "@/lib/interest-calculator";
import { HttpError } from "@/lib/rbac";
import { DASHBOARD_ROLES, getDashboardAnalytics, HORIZONS, type Horizon } from "@/modules/dashboard/service";

/** GET /api/dashboard/analytics?range=daily|weekly|monthly|quarterly|yearly&date=YYYY-MM-DD */
export async function GET(req: Request) {
  try {
    await requireSession(DASHBOARD_ROLES);
    const q = new URL(req.url).searchParams;
    const range = q.get("range") ?? "daily";
    if (!(HORIZONS as readonly string[]).includes(range)) throw new HttpError(400, "INVALID_RANGE", "range must be daily, weekly, monthly, quarterly or yearly.");
    const date = q.get("date");
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "INVALID_DATE", "date must be YYYY-MM-DD.");
    return NextResponse.json(await getDashboardAnalytics(range as Horizon, date ? toDateOnly(date) : businessToday()), { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}
