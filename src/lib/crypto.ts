import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

function getMasterKeyBuffer(): Buffer {
  const hexKey = process.env.VAULT_MASTER_KEY;
  if (!hexKey || !/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error("CRITICAL_SECURITY_ERROR: VAULT_MASTER_KEY must be a 64-character hex string (32 bytes).");
  }
  return Buffer.from(hexKey, "hex");
}

export interface EncryptedPayload {
  encryptedSecret: string; // hex ciphertext
  iv: string; // hex, 12 bytes
  authTag: string; // hex, 16 bytes
}

/** AES-256-GCM with a fresh random 12-byte IV per call. */
export function encryptVaultSecret(plaintextSecret: string): EncryptedPayload {
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, getMasterKeyBuffer(), iv, { authTagLength: AUTH_TAG_LENGTH_BYTES });
  const encrypted = Buffer.concat([cipher.update(plaintextSecret, "utf8"), cipher.final()]);
  return { encryptedSecret: encrypted.toString("hex"), iv: iv.toString("hex"), authTag: cipher.getAuthTag().toString("hex") };
}

/** Throws if the ciphertext, IV or tag was altered (GCM integrity check) or the key is wrong. */
export function decryptVaultSecret(payload: EncryptedPayload): string {
  const iv = Buffer.from(payload.iv, "hex");
  const authTag = Buffer.from(payload.authTag, "hex");
  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("VAULT_PAYLOAD_MALFORMED");
  }
  const decipher = crypto.createDecipheriv(ALGORITHM, getMasterKeyBuffer(), iv, { authTagLength: AUTH_TAG_LENGTH_BYTES });
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(Buffer.from(payload.encryptedSecret, "hex")), decipher.final()]).toString("utf8");
}
