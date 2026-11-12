import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { LEASE_APPROVE_ROLES, repossessLease, repossessSchema } from "@/modules/leases/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(LEASE_APPROVE_ROLES, { mutating: true });
    return NextResponse.json(await repossessLease(user, (await params).id, repossessSchema.parse(await readJson(req)), await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
