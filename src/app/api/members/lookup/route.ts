import { NextResponse } from "next/server";
import { errorResponse, requireSession } from "@/lib/http";
import { ALL_ROLES } from "@/lib/rbac";
import { lookupMembers } from "@/modules/members/queries";

/** Ctrl+K omni-search. */
export async function GET(req: Request) {
  try {
    const user = await requireSession(ALL_ROLES);
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 100);
    return NextResponse.json({ members: await lookupMembers(user, q) });
  } catch (err) {
    return errorResponse(err);
  }
}
