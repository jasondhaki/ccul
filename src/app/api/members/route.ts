import { NextResponse } from "next/server";
import { errorResponse, getRequestMeta, requireSession } from "@/lib/http";
import { ALL_ROLES, HttpError } from "@/lib/rbac";
import { searchMembers } from "@/modules/members/queries";
import { enrollMember, MEMBER_WRITE_ROLES } from "@/modules/members/service";

const STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED", "BLACKLISTED", "CLOSED", "DECEASED"] as const;

/** Member directory search (scoped). ?q=&status=&areaId=&page= */
export async function GET(req: Request) {
  try {
    const user = await requireSession(ALL_ROLES);
    const p = new URL(req.url).searchParams;
    const status = STATUSES.find((s) => s === p.get("status"));
    const result = await searchMembers(user, { q: p.get("q") ?? "", status, areaId: p.get("areaId") || undefined, page: Number(p.get("page")) || 1 });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}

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
