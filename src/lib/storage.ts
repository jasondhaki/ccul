import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { HttpError } from "@/lib/rbac";

/**
 * Private KYC / contract document storage (architecture spec §4.2). Files live outside `public/`
 * under `{LOCAL_UPLOAD_DIR}/{category}/{year}/{uuid}.{ext}`; the DB stores that relative key and
 * files are only ever streamed through the authenticated `/api/files/[...key]` route.
 */
export type UploadKind = "image" | "document";
export const UPLOAD_LIMITS: Record<UploadKind, { maxBytes: number; types: readonly DetectedType[] }> = {
  image: { maxBytes: 2 * 1024 * 1024, types: ["image/jpeg", "image/png", "image/webp"] },
  document: { maxBytes: 5 * 1024 * 1024, types: ["application/pdf", "image/jpeg", "image/png"] },
};

type DetectedType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
const EXT: Record<DetectedType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const MIME_BY_EXT: Record<string, DetectedType> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };
const KEY_PATTERN = /^[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)*\/\d{4}\/[0-9a-f-]{36}\.(?:jpg|png|webp|pdf)$/;

/** Identify the file by its magic bytes — the browser-supplied MIME type is never trusted. */
export function sniffType(bytes: Uint8Array): DetectedType | null {
  const b = (i: number) => bytes[i];
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}

function uploadRoot(): string {
  if ((process.env.STORAGE_DRIVER ?? "LOCAL") !== "LOCAL") {
    throw new HttpError(500, "STORAGE_DRIVER_UNSUPPORTED", "Only the LOCAL storage driver is available in this build.");
  }
  return path.resolve(process.env.LOCAL_UPLOAD_DIR ?? "./uploads");
}

/** Resolves a stored key to an absolute path, refusing anything that could escape the upload root. */
function resolveKey(key: string): string {
  if (!KEY_PATTERN.test(key)) throw new HttpError(404, "NOT_FOUND", "File not found.");
  const root = uploadRoot();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new HttpError(404, "NOT_FOUND", "File not found.");
  return full;
}

export function contentTypeForKey(key: string): DetectedType {
  return MIME_BY_EXT[key.split(".").pop() ?? ""] ?? "application/pdf";
}

/** Validates size + real type, then writes the file. Returns the relative storage key. */
export async function saveUpload(category: string, kind: UploadKind, file: Blob, now = new Date()): Promise<string> {
  if (!/^[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)*$/.test(category)) throw new Error(`Invalid upload category: ${category}`);
  const limits = UPLOAD_LIMITS[kind];
  if (file.size === 0) throw new HttpError(400, "FILE_EMPTY", "The uploaded file is empty.");
  if (file.size > limits.maxBytes) throw new HttpError(413, "FILE_TOO_LARGE", `File is larger than ${limits.maxBytes / 1024 / 1024} MB.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffType(bytes);
  if (!type || !limits.types.includes(type)) throw new HttpError(415, "FILE_TYPE", "Unsupported file type.");

  const key = `${category}/${now.getUTCFullYear()}/${randomUUID()}.${EXT[type]}`;
  const full = resolveKey(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, bytes, { flag: "wx", mode: 0o600 });
  return key;
}

export async function readUpload(key: string): Promise<Buffer> {
  try {
    return await fs.readFile(resolveKey(key));
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(404, "NOT_FOUND", "File not found.");
  }
}

/** Best-effort cleanup used when the DB transaction that referenced the files fails. */
export async function deleteUploads(keys: readonly (string | null | undefined)[]): Promise<void> {
  await Promise.all(keys.filter((k): k is string => Boolean(k)).map((k) => fs.rm(resolveKey(k), { force: true }).catch(() => undefined)));
}
