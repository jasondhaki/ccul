import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { changeStaffStatus } from "@/modules/staff/service";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSession(["SUPER_ADMIN"], { mutating: true });
    const { id } = await params;
    const result = await changeStaffStatus(actor, id, await readJson(req), await getRequestMeta());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
