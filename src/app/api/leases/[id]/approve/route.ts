import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { decideLease, LEASE_APPROVE_ROLES } from "@/modules/leases/service";

const schema = z.object({ approve: z.boolean(), reason: z.string().trim().max(500).optional() });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(LEASE_APPROVE_ROLES, { mutating: true });
    return NextResponse.json(await decideLease(user, (await params).id, schema.parse(await readJson(req)), await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
