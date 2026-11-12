import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { decideLoan, LOAN_APPROVE_ROLES } from "@/modules/loans/service";

const schema = z.object({ approve: z.boolean(), reason: z.string().trim().max(500).optional() });

/** POST { approve: true } approves; { approve: false, reason } rejects. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(LOAN_APPROVE_ROLES, { mutating: true });
    return NextResponse.json(await decideLoan(user, (await params).id, schema.parse(await readJson(req)), await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
