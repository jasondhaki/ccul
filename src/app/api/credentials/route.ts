import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, NO_STORE, readJson, requireSession } from "@/lib/http";
import { createCredential, listCredentials, VAULT_ROLES } from "@/modules/credentials/service";

export async function GET(req: Request) {
  try {
    const user = await requireSession(VAULT_ROLES);
    const category = new URL(req.url).searchParams.get("category") ?? undefined;
    return NextResponse.json({ credentials: await listCredentials(user, category) }, { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireSession(["SUPER_ADMIN"], { mutating: true });
    const credential = await createCredential(user, await readJson(req), await getRequestMeta());
    return NextResponse.json({ credential }, { status: 201, headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}
