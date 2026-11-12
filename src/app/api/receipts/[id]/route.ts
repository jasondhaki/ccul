import { NextResponse } from "next/server";
import { errorResponse, requireSession } from "@/lib/http";
import { ALL_ROLES } from "@/lib/rbac";
import { getReceipt } from "@/modules/collections/service";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(ALL_ROLES);
    return NextResponse.json(await getReceipt(user, (await params).id));
  } catch (err) {
    return errorResponse(err);
  }
}
