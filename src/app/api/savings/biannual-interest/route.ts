import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { biannualInterestSchema, INTEREST_PREVIEW_ROLES, runBiannualInterest } from "@/modules/savings/interest";

/** POST /api/savings/biannual-interest { mode: PREVIEW | POST, year, period } */
export async function POST(req: Request) {
  try {
    const user = await requireSession(INTEREST_PREVIEW_ROLES, { mutating: true });
    const input = biannualInterestSchema.parse(await readJson(req));
    return NextResponse.json(await runBiannualInterest(user, input, await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
