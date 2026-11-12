import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "Cmccul@2026";

async function login(page: Page, username: string) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  // The language is remembered per user; start every test in English.
  const en = page.getByRole("button", { name: "EN", exact: true });
  if ((await en.getAttribute("aria-pressed")) !== "true") await en.click();
}

test.describe("back office (accountant)", () => {
  test.beforeEach(async ({ page }) => login(page, "accountant"));

  test("dashboard renders KPIs and the cashflow chart", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Executive Analytics Dashboard" })).toBeVisible();
    await expect(page.locator(".recharts-surface").first()).toBeVisible();
    await page.getByRole("tab", { name: "Monthly" }).click();
    await expect(page).toHaveURL(/range=monthly/);
  });

  test("EN | বাংলা toggle switches labels and numerals instantly", async ({ page }) => {
    await page.getByRole("button", { name: "বাংলা", exact: true }).click();
    await expect(page.getByRole("heading", { name: "নির্বাহী বিশ্লেষণ ড্যাশবোর্ড" })).toBeVisible();
    await expect(page.locator("main")).toContainText(/[০-৯]/);
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Executive Analytics Dashboard" })).toBeVisible();
  });

  test("global hotkeys F2, F4, F8 and Ctrl+K", async ({ page }) => {
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog", { name: "Find Member" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("main").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("F4");
    await expect(page).toHaveURL(/\/vouchers\/new$/);
    await page.keyboard.press("F8");
    await expect(page).toHaveURL(/\/members\/new$/);
    await page.keyboard.press("F2");
    await expect(page).toHaveURL(/\/collections\/new$/);
  });

  test("receipt terminal: Enter lookup → row 01, Enter/↓ navigation, F9 quick fill, Ctrl+Enter validation, state survives language toggle", async ({ page }) => {
    await page.goto("/collections/new");
    const memberNo = page.getByPlaceholder("1042");
    await memberNo.fill("1038");
    await memberNo.press("Enter");
    const row01 = page.getByLabel("Taka 01", { exact: true });
    await expect(row01).toBeFocused();
    await row01.press("Enter");
    await expect(page.getByLabel("Taka 02", { exact: true })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByLabel("Taka 03", { exact: true })).toBeFocused();

    await page.keyboard.press("Control+Enter"); // nothing entered → validation, no posting
    await expect(page.getByText("Enter at least one amount.")).toBeVisible();

    await page.keyboard.press("F9");
    const amounts = page.getByLabel(/^Taka \d{2}$/);
    await expect.poll(async () => (await amounts.evaluateAll((els) => els.filter((e) => (e as HTMLInputElement).value.trim() !== "").length))).toBeGreaterThan(0);
    const before = await amounts.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));

    await page.getByRole("button", { name: "বাংলা", exact: true }).click();
    await expect(page.getByPlaceholder("1042")).toHaveValue("1038");
    const after = await page.getByLabel(/^টাকা \d{2}$/).evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    expect(after).toEqual(before);
    await page.getByRole("button", { name: "EN", exact: true }).click();
  });

  test("financial statements tie out and print without controls", async ({ page }) => {
    for (const s of ["trial-balance", "balance-sheet", "receipts-payments"]) {
      await page.goto(`/accounting?statement=${s}`);
      await expect(page.getByRole("status")).toContainText("Balanced");
    }
    await page.goto("/accounting?statement=cash-book");
    await expect(page.locator("section").getByText("Cash Book", { exact: true })).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("button", { name: /Print/ })).toBeHidden();
    await expect(page.locator("section").getByText("Cash Book", { exact: true })).toBeVisible();
    await page.emulateMedia({ media: "screen" });
  });

  test("daily field collection sheet prints A4 landscape for an officer", async ({ page }) => {
    await page.goto("/collections/field-sheet");
    const select = page.getByLabel("Field officer");
    const first = await select.locator("option:not([disabled])").first().getAttribute("value");
    await select.selectOption(first!);
    await expect(page).toHaveURL(/officer=/);
    await expect(page.locator("section").getByText("Daily Field Collection Sheet")).toBeVisible();
    expect(await page.content()).toContain("size: A4 landscape");
  });

  test("excel exports download as .xlsx; backups are Super Admin only", async ({ page }) => {
    await page.goto("/accounting/settings");
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: /Download/ }).first().click();
    expect((await download).suggestedFilename()).toBe("CMCCUL-Members-Shares.xlsx");
    await expect(page.getByText("Only a Super Admin can download backups.")).toBeVisible();
    const res = await page.request.post("/api/backups", { headers: { Origin: `http://localhost:${process.env.E2E_PORT ?? "3123"}` } });
    expect(res.status()).toBe(403);
  });
});

test("role isolation: a teller cannot open financial statements", async ({ page }) => {
  await login(page, "teller");
  await page.goto("/accounting");
  await expect(page.getByText("You do not have permission to open this page.")).toBeVisible();
  expect((await page.request.get("/api/accounting/statements?statement=trial-balance")).status()).toBe(403);
});

test("field officers land on the mobile app, not the back office", async ({ page }) => {
  await login(page, "fo.tejgaon");
  await page.goto("/");
  await expect(page).toHaveURL(/\/field/);
});

test("super admin downloads an encrypted backup from settings", async ({ page }) => {
  await login(page, "superadmin");
  await page.goto("/accounting/settings");
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: /Download Encrypted Backup/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^cmccul-backup-\d{4}-\d{2}-\d{2}-\d{6}\.sql\.gz\.enc$/);
  await expect(page.getByText("Backup downloaded.")).toBeVisible();
});

test("main menu → member list with balances → member 360° profile", async ({ page }) => {
  await login(page, "accountant");
  const menu = page.getByRole("navigation", { name: "Main menu" });
  await menu.getByRole("link", { name: "Members" }).click();
  await expect(page).toHaveURL(/\/members$/);
  await expect(menu.getByRole("link", { name: "Members" })).toHaveAttribute("aria-current", "page");
  for (const h of ["Share", "Savings", "MSS/CESS/FDR", "Loan Due"]) await expect(page.getByRole("columnheader", { name: h })).toBeVisible();
  const first = page.locator("tbody tr").first().locator("a").first();
  await first.click();
  await expect(page).toHaveURL(/\/members\/[^/]+$/);
  await expect(page.getByText("Personal Details")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Share & Savings" })).toBeVisible();
});

test("teller menu hides statements and settings", async ({ page }) => {
  await login(page, "teller");
  const menu = page.getByRole("navigation", { name: "Main menu" });
  await expect(menu.getByRole("link", { name: "Members" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Financial Statements" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Settings & Exports" })).toHaveCount(0);
});

test("GL ledger presets and the daily journal", async ({ page }) => {
  await login(page, "accountant");
  await page.goto("/accounting?statement=gl-ledger&accounts=penalty");
  await expect(page.locator("section").getByText("General Ledger", { exact: true })).toBeVisible();
  await expect(page.locator("section")).toContainText("4030");
  await page.getByLabel("Ledger head").selectOption("service");
  await expect(page).toHaveURL(/accounts=service/);
  await page.getByRole("button", { name: "Daily Journal" }).click();
  await expect(page).toHaveURL(/statement=journal/);
  await expect(page.locator("section").getByText("Transaction Journal", { exact: true })).toBeVisible();
});
