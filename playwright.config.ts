import { defineConfig, devices } from "@playwright/test";

const PORT = process.env.E2E_PORT ?? "3123"; // override when the app is already running on 3123

/**
 * End-to-end smoke suite against a production build (`npm run build` first) on :3123, using the
 * seeded dev database. Specs are read-only: they stop short of posting receipts or closing books.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, locale: "en-GB", timezoneId: "Asia/Dhaka", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: { command: `npx next start -p ${PORT}`, url: `http://localhost:${PORT}/login`, reuseExistingServer: false, timeout: 120_000 },
});
