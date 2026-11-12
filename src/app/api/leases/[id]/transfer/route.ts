import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, requireSession } from "@/lib/http";
import { LEASE_APPROVE_ROLES, transferOwnership } from "@/modules/leases/service";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(LEASE_APPROVE_ROLES, { mutating: true });
    return NextResponse.json(await transferOwnership(user, (await params).id, await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
