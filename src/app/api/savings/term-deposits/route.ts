import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, requireSession } from "@/lib/http";
import { HttpError } from "@/lib/rbac";
import { openTermDeposit, openTermSchema, SCHEME_WRITE_ROLES } from "@/modules/savings/schemes";

/** multipart/form-data: `data` (JSON) + `document` (CESS birth certificate / school admission proof). */
export async function POST(req: Request) {
  try {
    const user = await requireSession(SCHEME_WRITE_ROLES, { mutating: true });
    const form = await req.formData().catch(() => {
      throw new HttpError(400, "BAD_FORM", "Expected multipart/form-data.");
    });
    let data: unknown;
    try {
      data = JSON.parse(String(form.get("data") ?? ""));
    } catch {
      throw new HttpError(400, "BAD_JSON", "Field `data` must be valid JSON.");
    }
    const doc = form.get("document");
    const result = await openTermDeposit(user, openTermSchema.parse(data), doc instanceof File && doc.size > 0 ? doc : null, await getRequestMeta());
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
