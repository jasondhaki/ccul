import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, NO_STORE, readJson, requireSession } from "@/lib/http";
import { revealCredential, VAULT_ROLES } from "@/modules/credentials/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(VAULT_ROLES, { mutating: true });
    const result = await revealCredential(user, (await params).id, await readJson(req), await getRequestMeta());
    return NextResponse.json(result, { headers: { ...NO_STORE, Pragma: "no-cache" } });
  } catch (err) {
    return errorResponse(err);
  }
}
