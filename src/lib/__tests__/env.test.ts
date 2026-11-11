import { describe, expect, it } from "vitest";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  AUTH_SECRET: "x".repeat(32),
  VAULT_MASTER_KEY: "a".repeat(64),
};

describe("env validation", async () => {
  Object.assign(process.env, base);
  const { parseEnv } = await import("@/env");

  it("accepts a valid config and applies defaults", () => {
    const env = parseEnv(base);
    expect(env.SMS_PROVIDER).toBe("CONSOLE_MOCK");
    expect(env.SMTP_PORT).toBe(587);
  });

  it("rejects a vault key that is not 64 hex chars", () => {
    expect(() => parseEnv({ ...base, VAULT_MASTER_KEY: "abc" })).toThrow(/VAULT_MASTER_KEY/);
  });

  it("rejects a short AUTH_SECRET", () => {
    expect(() => parseEnv({ ...base, AUTH_SECRET: "short" })).toThrow(/AUTH_SECRET/);
  });
});
