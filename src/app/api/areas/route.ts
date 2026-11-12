import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { ALL_ROLES } from "@/lib/rbac";
import { AREA_MANAGER_ROLES, createArea, listAreas } from "@/modules/areas/service";

export async function GET(req: Request) {
  try {
    await requireSession(ALL_ROLES);
    const activeOnly = new URL(req.url).searchParams.get("active") === "1";
    return NextResponse.json({ areas: await listAreas({ activeOnly }) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireSession(AREA_MANAGER_ROLES, { mutating: true });
    return NextResponse.json({ area: await createArea(actor, await readJson(req), await getRequestMeta()) }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
