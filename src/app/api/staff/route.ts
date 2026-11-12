import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { createStaff, listStaff } from "@/modules/staff/service";

export async function GET() {
  try {
    await requireSession(["SUPER_ADMIN"]);
    return NextResponse.json({ staff: await listStaff() });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireSession(["SUPER_ADMIN"], { mutating: true });
    const staff = await createStaff(actor, await readJson(req), await getRequestMeta());
    return NextResponse.json({ staff }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
