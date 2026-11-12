import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { AREA_MANAGER_ROLES, assignOfficerArea } from "@/modules/areas/service";

export async function POST(req: Request) {
  try {
    const actor = await requireSession(AREA_MANAGER_ROLES, { mutating: true });
    return NextResponse.json(await assignOfficerArea(actor, await readJson(req), await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
