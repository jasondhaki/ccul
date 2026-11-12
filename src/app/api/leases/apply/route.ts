import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { applyForLease, applyLeaseSchema, LEASE_APPLY_ROLES } from "@/modules/leases/service";

export async function POST(req: Request) {
  try {
    const user = await requireSession(LEASE_APPLY_ROLES, { mutating: true });
    return NextResponse.json(await applyForLease(user, applyLeaseSchema.parse(await readJson(req)), await getRequestMeta()), { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
