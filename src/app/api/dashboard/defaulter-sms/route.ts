import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, readJson, requireSession } from "@/lib/http";
import { businessToday } from "@/lib/interest-calculator";
import { ALERT_SMS_ROLES, sendDefaulterSmsAlert } from "@/modules/dashboard/service";

const Body = z.object({ kind: z.enum(["LOAN", "TERM_DEPOSIT"]), accountId: z.string().min(1).max(64) });

/** POST /api/dashboard/defaulter-sms — watchlist one-click overdue SMS. */
export async function POST(req: Request) {
  try {
    await requireSession(ALERT_SMS_ROLES, { mutating: true });
    const body = Body.parse(await readJson(req));
    return NextResponse.json(await sendDefaulterSmsAlert(body.kind, body.accountId, businessToday()));
  } catch (err) {
    return errorResponse(err);
  }
}
