import { execSync } from "node:child_process";

/** Applies migrations to the isolated test database (created on first run). Skips if Postgres is unreachable. */
export default function setup() {
  if (!process.env.DATABASE_URL) return;
  try {
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env });
  } catch (err) {
    console.warn("[test setup] Could not migrate test database; DB integration tests will be skipped.\n", String(err));
  }
}
