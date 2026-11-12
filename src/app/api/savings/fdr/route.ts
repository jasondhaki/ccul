import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { openFdr, openFdrSchema, SCHEME_WRITE_ROLES } from "@/modules/savings/schemes";

export async function POST(req: Request) {
  try {
    const user = await requireSession(SCHEME_WRITE_ROLES, { mutating: true });
    return NextResponse.json(await openFdr(user, openFdrSchema.parse(await readJson(req)), await getRequestMeta()), { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
