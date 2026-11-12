import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { disburseLease, disburseLeaseSchema, LEASE_APPROVE_ROLES } from "@/modules/leases/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(LEASE_APPROVE_ROLES, { mutating: true });
    const result = await disburseLease(user, (await params).id, disburseLeaseSchema.parse(await readJson(req)), await getRequestMeta());
    return NextResponse.json(result, { status: result.replay ? 200 : 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
