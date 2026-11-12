import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { AREA_MANAGER_ROLES, updateArea } from "@/modules/areas/service";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSession(AREA_MANAGER_ROLES, { mutating: true });
    return NextResponse.json({ area: await updateArea(actor, (await params).id, await readJson(req), await getRequestMeta()) });
  } catch (err) {
    return errorResponse(err);
  }
}
