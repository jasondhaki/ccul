/**
 * Encrypted PostgreSQL backups (docs/architecture_and_infrastructure_specification.md §5.1):
 * pg_dump (custom format) → gzip → AES-256-GCM (VAULT_MASTER_KEY), streamed so memory stays flat.
 *
 * File layout: "CMCCULBK" | version 0x01 | 12-byte IV | ciphertext … | 16-byte GCM tag.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Transform, type TransformCallback } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";

const MAGIC = Buffer.from("CMCCULBK", "ascii");
const VERSION = 1;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + 1 + IV_LEN;
export const BACKUP_NAME = /^cmccul-backup-(\d{4}-\d{2}-\d{2})(?:-(\d{6}))?\.sql\.gz\.enc$/;

function masterKey(): Buffer {
  const hex = process.env.VAULT_MASTER_KEY;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error("CRITICAL_SECURITY_ERROR: VAULT_MASTER_KEY must be a 64-character hex string (32 bytes).");
  return Buffer.from(hex, "hex");
}

export function backupDir(): string {
  return path.resolve(process.env.BACKUP_STORAGE_DIR || "./backups");
}

/**
 * pg_dump command line. On a server pg_dump is on PATH (or PG_DUMP_BIN). For a dev database that
 * lives in Docker, PG_DUMP_DOCKER_CONTAINER runs the container's own pg_dump against its local port.
 */
function dumpCommand(databaseUrl: string): { cmd: string; args: string[] } {
  const url = new URL(databaseUrl);
  url.search = ""; // Prisma-only params (schema=…) are not libpq options
  const flags = ["--format=custom", "--no-owner", "--no-privileges"];
  const container = process.env.PG_DUMP_DOCKER_CONTAINER;
  if (container) {
    url.hostname = "localhost";
    url.port = "5432";
    return { cmd: "docker", args: ["exec", container, "pg_dump", ...flags, `--dbname=${url.toString()}`] };
  }
  return { cmd: process.env.PG_DUMP_BIN || "pg_dump", args: [...flags, `--dbname=${url.toString()}`] };
}

/** Appends the GCM tag once the cipher has seen every byte. */
function gcmEncryptStream(key: Buffer) {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  let headerSent = false;
  return new Transform({
    transform(chunk: Buffer, _enc, cb: TransformCallback) {
      if (!headerSent) {
        this.push(Buffer.concat([MAGIC, Buffer.from([VERSION]), iv]));
        headerSent = true;
      }
      cb(null, cipher.update(chunk));
    },
    flush(cb: TransformCallback) {
      if (!headerSent) this.push(Buffer.concat([MAGIC, Buffer.from([VERSION]), iv]));
      this.push(cipher.final());
      cb(null, cipher.getAuthTag());
    },
  });
}

export interface BackupResult {
  file: string;
  fileName: string;
  bytes: number;
  pruned: string[];
}

/** Dumps DATABASE_URL into BACKUP_STORAGE_DIR, then applies the retention policy. */
export async function createEncryptedBackup(now: Date = new Date(), databaseUrl = process.env.DATABASE_URL): Promise<BackupResult> {
  if (!databaseUrl) throw new Error("DATABASE_URL is not set.");
  const key = masterKey();
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .format(now).replace(/[^\d]/g, ""); // YYYYMMDDHHmmss
  const fileName = `cmccul-backup-${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}-${stamp.slice(8, 14)}.sql.gz.enc`;
  const file = path.join(dir, fileName);
  const partial = `${file}.partial`;

  const { cmd, args } = dumpCommand(databaseUrl);
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let stderr = "";
  child.stderr.on("data", (d: Buffer) => { stderr = (stderr + d.toString()).slice(-2000); });
  const exited = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  try {
    await pipeline(child.stdout, zlib.createGzip({ level: 6 }), gcmEncryptStream(key), fs.createWriteStream(partial, { mode: 0o600 }));
    const code = await exited;
    if (code !== 0) throw new Error(`pg_dump exited with code ${code}: ${stderr.trim()}`);
    fs.renameSync(partial, file);
  } catch (err) {
    fs.rmSync(partial, { force: true });
    throw err;
  }
  return { file, fileName, bytes: fs.statSync(file).size, pruned: pruneBackups(dir) };
}

/**
 * Decrypts a backup to a plain pg_dump archive (restore with `pg_restore`). The GCM tag is
 * verified at the end; a tampered file or wrong key throws and the partial output is removed.
 */
export async function decryptBackup(input: string, output: string): Promise<void> {
  const size = fs.statSync(input).size;
  if (size < HEADER_LEN + TAG_LEN) throw new Error("BACKUP_TRUNCATED");
  const fd = fs.openSync(input, "r");
  const header = Buffer.alloc(HEADER_LEN);
  const tag = Buffer.alloc(TAG_LEN);
  try {
    fs.readSync(fd, header, 0, HEADER_LEN, 0);
    fs.readSync(fd, tag, 0, TAG_LEN, size - TAG_LEN);
  } finally {
    fs.closeSync(fd);
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC) || header[MAGIC.length] !== VERSION) throw new Error("NOT_A_CMCCUL_BACKUP");
  const decipher = crypto.createDecipheriv("aes-256-gcm", masterKey(), header.subarray(MAGIC.length + 1), { authTagLength: TAG_LEN });
  decipher.setAuthTag(tag);
  try {
    await pipeline(fs.createReadStream(input, { start: HEADER_LEN, end: size - TAG_LEN - 1 }), decipher, zlib.createGunzip(), fs.createWriteStream(output));
  } catch (err) {
    fs.rmSync(output, { force: true });
    throw err;
  }
}

/**
 * Retention: newest backup of each of the last 30 days, plus the newest backup of each of the
 * last 12 months (the month-end copy). Everything else matching the backup name is deleted.
 */
export function selectBackupsToPrune(fileNames: string[]): string[] {
  const parsed = fileNames
    .map((f) => ({ f, m: BACKUP_NAME.exec(f) }))
    .filter((x): x is { f: string; m: RegExpExecArray } => x.m !== null)
    .map(({ f, m }) => ({ f, day: m[1]!, key: `${m[1]}-${m[2] ?? "000000"}` }))
    .sort((a, b) => b.key.localeCompare(a.key)); // newest first
  const keep = new Set<string>();
  const days = new Set<string>();
  const months = new Set<string>();
  for (const b of parsed) {
    if (!days.has(b.day) && days.size < 30) {
      days.add(b.day);
      keep.add(b.f);
    }
    const month = b.day.slice(0, 7);
    if (!months.has(month) && months.size < 12) {
      months.add(month);
      keep.add(b.f);
    }
  }
  return parsed.filter((b) => !keep.has(b.f)).map((b) => b.f);
}

function pruneBackups(dir: string): string[] {
  const doomed = selectBackupsToPrune(fs.readdirSync(dir));
  for (const f of doomed) fs.rmSync(path.join(dir, f), { force: true });
  return doomed;
}
