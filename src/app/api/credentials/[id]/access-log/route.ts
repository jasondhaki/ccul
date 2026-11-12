import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, requireSession } from "@/lib/http";
import { credentialAccessLog, VAULT_ROLES } from "@/modules/credentials/service";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSession(VAULT_ROLES);
    return NextResponse.json({ entries: await credentialAccessLog(user, (await params).id) }, { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}
