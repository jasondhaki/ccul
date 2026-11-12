import { errorResponse, requireSession } from "@/lib/http";
import { prisma } from "@/lib/db";
import { ALL_ROLES, buildMemberScopeWhere, HttpError } from "@/lib/rbac";
import { contentTypeForKey, readUpload } from "@/lib/storage";
import { findFileOwnerMemberId } from "@/modules/members/service";

/** Streams a private KYC file after checking the viewer may see the member it belongs to. */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  try {
    const user = await requireSession(ALL_ROLES);
    const key = (await params).key.join("/");
    const memberId = await findFileOwnerMemberId(key);
    if (!memberId) throw new HttpError(404, "NOT_FOUND", "File not found.");
    const visible = await prisma.member.count({ where: { AND: [{ id: memberId }, buildMemberScopeWhere(user)] } });
    if (!visible) throw new HttpError(404, "NOT_FOUND", "File not found.");
    const body = await readUpload(key);
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": contentTypeForKey(key),
        "Content-Disposition": "inline",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
