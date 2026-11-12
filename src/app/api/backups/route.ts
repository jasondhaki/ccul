import fs from "node:fs";
import { Readable } from "node:stream";
import { writeAuditNow } from "@/lib/audit";
import { createEncryptedBackup } from "@/lib/backup";
import { errorResponse, getRequestMeta, requireSession } from "@/lib/http";

export const runtime = "nodejs";

/** POST — takes a fresh encrypted backup and streams it (SUPER_ADMIN). The file stays in BACKUP_STORAGE_DIR. */
export async function POST() {
  try {
    const user = await requireSession(["SUPER_ADMIN"], { mutating: true });
    const r = await createEncryptedBackup();
    const meta = await getRequestMeta();
    await writeAuditNow({ actor: { id: user.id, role: user.role }, action: "BACKUP_DOWNLOADED", entityType: "Backup", entityId: r.fileName, after: { bytes: r.bytes, pruned: r.pruned.length }, ...meta });
    return new Response(Readable.toWeb(fs.createReadStream(r.file)) as ReadableStream, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${r.fileName}"`,
        "Content-Length": String(r.bytes),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
