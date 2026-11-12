import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  NEXTAUTH_URL: z.string().url().default("http://localhost:3000"),

  // 32-byte (64 hex chars) master key for the Credentials Vault & DB backups
  VAULT_MASTER_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "VAULT_MASTER_KEY must be a 64-character hex string (32 bytes)"),

  SMS_PROVIDER: z.enum(["SSL_WIRELESS", "MIMSMS", "GREENWEB", "BULKSMSBD", "CONSOLE_MOCK"]).default("CONSOLE_MOCK"),
  SMS_API_URL: z.string().url().optional(),
  SMS_API_KEY: z.string().optional(),
  SMS_SENDER_ID: z.string().default("CMCCUL"),
  // Sign-off appended to "account credited" SMS, e.g. "(The MCCHS Ltd.)".
  SMS_SIGNATURE: z.string().default("The MCCHS Ltd."),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('"CMCCUL Dhaka" <mitobayee@yahoo.com>'),

  STORAGE_DRIVER: z.enum(["LOCAL", "S3_R2"]).default("LOCAL"),
  LOCAL_UPLOAD_DIR: z.string().default("./uploads"),
  S3_ENDPOINT: z.string().url().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  BACKUP_STORAGE_DIR: z.string().default("./backups"),
  PG_DUMP_BIN: z.string().optional(),
  PG_DUMP_DOCKER_CONTAINER: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}

export const env = parseEnv(process.env);
