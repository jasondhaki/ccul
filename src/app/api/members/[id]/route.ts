import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, readJson, requireSession } from "@/lib/http";
import { HttpError } from "@/lib/rbac";
import { deleteMember, MEMBER_DELETE_ROLES, MEMBER_WRITE_ROLES, updateMember } from "@/modules/members/service";

/** Accepts multipart/form-data: `data` (JSON edit payload) + optional replacement `photo` and `signature` files. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSession(MEMBER_WRITE_ROLES, { mutating: true });
    const form = await req.formData().catch(() => {
      throw new HttpError(400, "BAD_FORM", "Expected multipart/form-data.");
    });
    let data: unknown;
    try {
      data = JSON.parse(String(form.get("data") ?? ""));
    } catch {
      throw new HttpError(400, "BAD_JSON", "Field `data` must be valid JSON.");
    }
    const file = (name: string) => {
      const v = form.get(name);
      return v instanceof Blob && v.size > 0 ? v : null;
    };
    return NextResponse.json(await updateMember(actor, (await params).id, data, { photo: file("photo"), signature: file("signature") }, await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}

/** JSON `{ reason, pin }`. Only members with no financial history can be deleted. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSession(MEMBER_DELETE_ROLES, { mutating: true });
    return NextResponse.json(await deleteMember(actor, (await params).id, await readJson(req), await getRequestMeta()));
  } catch (err) {
    return errorResponse(err);
  }
}
