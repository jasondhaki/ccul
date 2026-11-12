/**
 * Encrypted database backup CLI.
 *   npx tsx scripts/backup-db.ts                     → pg_dump | gzip | AES-256-GCM into BACKUP_STORAGE_DIR
 *   npx tsx scripts/backup-db.ts --decrypt IN OUT    → plain pg_dump archive (then: pg_restore -d <db> OUT)
 */
import fs from "node:fs";
import { createEncryptedBackup, decryptBackup } from "../src/lib/backup";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  const [flag, input, output] = process.argv.slice(2);
  if (flag === "--decrypt") {
    if (!input || !output) throw new Error("Usage: backup-db.ts --decrypt <file.sql.gz.enc> <out.dump>");
    await decryptBackup(input, output);
    console.info(`Decrypted ${input} → ${output}. Restore with: pg_restore --clean --if-exists -d <DATABASE_URL> ${output}`);
    return;
  }
  const r = await createEncryptedBackup();
  console.info(`Backup written: ${r.file} (${r.bytes} bytes)${r.pruned.length ? `; pruned ${r.pruned.length} old backup(s)` : ""}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
