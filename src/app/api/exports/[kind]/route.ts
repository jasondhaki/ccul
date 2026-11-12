import { writeAuditNow } from "@/lib/audit";
import { errorResponse, getRequestMeta, requireSession } from "@/lib/http";
import { buildExport, EXPORT_ROLES } from "@/modules/exports/service";

export const runtime = "nodejs";

/** GET /api/exports/members|schemes|loans|ledger[?month=YYYY-MM] → .xlsx download (audited: contains member PII). */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  try {
    const user = await requireSession(EXPORT_ROLES);
    const { kind } = await params;
    const month = new URL(req.url).searchParams.get("month");
    const { fileName, buffer } = await buildExport(kind, { month });
    await writeAuditNow({ actor: { id: user.id, role: user.role }, action: "EXPORT_DOWNLOADED", entityType: "Export", entityId: fileName, after: { kind, month }, ...(await getRequestMeta()) });
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
