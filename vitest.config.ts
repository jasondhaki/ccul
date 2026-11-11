import { defineConfig } from "vitest/config";
import path from "node:path";
import fs from "node:fs";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // DB integration suites share one Postgres; run files serially.
    fileParallelism: false,
  },
});
