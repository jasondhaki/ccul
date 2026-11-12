import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, requireSession } from "@/lib/http";
import { HttpError } from "@/lib/rbac";
import { enrollMember, MEMBER_WRITE_ROLES } from "@/modules/members/service";

/** Accepts multipart/form-data: `data` (JSON enrollment payload) + optional `photo` and `signature` files. */
export async function POST(req: Request) {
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
    const member = await enrollMember(actor, data, { photo: file("photo"), signature: file("signature") }, await getRequestMeta());
    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
