import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, NO_STORE, readJson, requireSession } from "@/lib/http";
import { deleteCredential, updateCredential } from "@/modules/credentials/service";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const user = await requireSession(["SUPER_ADMIN"], { mutating: true });
    const credential = await updateCredential(user, (await params).id, await readJson(req), await getRequestMeta());
    return NextResponse.json({ credential }, { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const user = await requireSession(["SUPER_ADMIN"], { mutating: true });
    await deleteCredential(user, (await params).id, await readJson(req), await getRequestMeta());
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}
