import { NextResponse } from "next/server";
import { parseDateBd } from "@/lib/formatters";
import { errorResponse, requireSession } from "@/lib/http";
import { ALL_ROLES, HttpError } from "@/lib/rbac";
import { getPassbook } from "@/modules/members/queries";

const date = (v: string | null) => {
  if (!v) return undefined;
  try {
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : parseDateBd(v);
  } catch {
    throw new HttpError(400, "INVALID_DATE", "Dates must be DD-MM-YYYY.");
  }
};

/** ?account=&from=&to= */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(ALL_ROLES);
    const p = new URL(req.url).searchParams;
    const rows = await getPassbook(user, (await params).id, { accountNo: p.get("account") || undefined, from: date(p.get("from")), to: date(p.get("to")) });
    return NextResponse.json({ rows });
  } catch (err) {
    return errorResponse(err);
  }
}
