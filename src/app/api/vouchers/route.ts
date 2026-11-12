import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { addDays, businessToday, toDateOnly } from "@/lib/interest-calculator";
import { HttpError } from "@/lib/rbac";
import { createVoucher, createVoucherSchema, listVouchers, VOUCHER_ROLES } from "@/modules/vouchers/service";

export async function POST(req: Request) {
  try {
    const user = await requireSession(VOUCHER_ROLES, { mutating: true });
    const input = createVoucherSchema.parse(await readJson(req));
    const { voucher, replay } = await createVoucher(user, input, await getRequestMeta());
    return NextResponse.json(voucher, { status: replay ? 200 : 201, headers: replay ? { "X-Idempotent-Replay": "true" } : undefined });
  } catch (err) {
    return errorResponse(err);
  }
}

/** GET /api/vouchers?from=YYYY-MM-DD&to=YYYY-MM-DD (defaults: last 7 days). */
export async function GET(req: Request) {
  try {
    await requireSession([...VOUCHER_ROLES, "AUDITOR"]);
    const url = new URL(req.url);
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    if ((from && !iso.test(from)) || (to && !iso.test(to))) throw new HttpError(400, "INVALID_DATE", "Use YYYY-MM-DD.");
    const end = to ? toDateOnly(to) : businessToday();
    return NextResponse.json(await listVouchers(from ? toDateOnly(from) : addDays(end, -7), end));
  } catch (err) {
    return errorResponse(err);
  }
}
