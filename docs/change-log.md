# Change Log

Every change made after the main build plan was finished. Newest first.

Each entry says **what changed**, **why**, **what you'll see**, **which files**, and **how it was checked**.

---

## #2: New items from `technical_requirements_specification.txt` (13-11-2026)

**What you asked for:** Read the new requirements prompt, add anything we don't already have, and leave everything else alone.

**What was already built** (no changes): member KYC, photo, signature, up to 3 nominees with photos, ID card, automatic member and account numbers, general savings with June/December interest on the 5th-to-month-end minimum balance (৳20 minimum), MSS (5/10 years), CESS (14/21 years, age check, documents), FDR, all receipt codes 01–14 + Others (they match our receipt exactly), loans with guarantors and schedules, grace-period fines, defaulter alerts, Cash Book, Bank Ledger, I&E, Trial Balance, Balance Sheet and year-end closing.

**What was new, and is now added:**

1. **"Account credited" SMS every time money is posted.** It uses the exact template from the requirements:
   `Dear A/C holder - A/C #S16267 has been credited Tk.100.00 on 27/10/2026. Current Balance: 8727.00 (The MCCHS Ltd.)`
   - It's sent for share, general savings, MSS/CESS installments, FDR deposits, loan principal repayments and lease rentals. Each account on a receipt gets one SMS, showing that account's new balance.
   - It goes out for counter receipts as soon as they're saved, and for field collections when a manager verifies the batch.
   - It's sent only **after** the money is safely saved. If the SMS company is down, the receipt is not affected.
   - It's logged in the notification log, and it obeys the existing "SMS notifications on/off" switch.
   - The sign-off text is the `SMS_SIGNATURE` setting (default "The MCCHS Ltd."). See decisions #22 and #23.
2. **GL Ledger tab** in Financial Statements (`/accounting` → GL Ledger): a running ledger for any account head, with two ready-made choices:
   - **Service charge collections** (heads 4010, 4015, 4018)
   - **Penalty / fine collections** (heads 4020, 4030, 4040)
   - …or pick any single head from the chart of accounts. It shows the opening balance, every posting and a running balance, and prints on A4.
3. **Daily Journal tab** (জাবেদা বহি): every accounting entry for the day (or any date range), with its debit and credit lines and totals. It opens on a single day by default, and shows at most 1,500 entries at a time, with a warning if there are more.

**Files:**
- `src/modules/notifications/credit-alerts.ts` (new): the SMS wording and sending
- `src/modules/collections/service.ts`, `src/modules/collections/batches.ts`: send the SMS after a receipt or batch is saved
- `src/env.ts`, `.env.example`: the `SMS_SIGNATURE` setting
- `src/modules/accounting/statements.ts`: `getGlLedger`, `getJournal`, ledger presets. The Cash Book and Bank Ledger now use the same ledger code.
- `src/app/(backoffice)/accounting/statements.tsx`, `page.tsx`, `src/app/api/accounting/statements/route.ts`: new tabs and the head picker
- `locales/en.json`, `locales/bn.json`: labels
- `playwright.config.ts`: browser tests can run on another port (`E2E_PORT=3124`) when the app is already running on 3123

**How it was checked:**
- 6 new unit tests: the SMS text matches the template character for character; a real posted receipt sends exactly one SMS per deposit account with the right new balance and no SMS for the admission fee; nothing is sent when SMS is switched off; the fee shows up in its GL ledger; the receipt's journal entry balances.
- All 168 unit tests and all 13 browser tests pass, plus typecheck, lint and a production build.

---

## #1: Main menu and balances in the member list (13-11-2026)

**What you asked for:** A screen listing every member and their data, where clicking a member opens their full details.

**What I found:** Both screens already existed:
- **Member list:** `/members`
- **Member profile:** `/members/<id>`. It shows personal details, photo and signature, nominees, share and savings accounts, schemes, FDRs, loans, guarantees, the passbook and the ID card.

They were hard to find because the back office had **no menu at all**. A page could only be reached by typing its address or from a dashboard button.

**What changed:**

1. **New main menu on every back-office page**, just under the blue top bar:
   - Home · Members · New Receipt · Daily Scroll · Field Batches · Vouchers · Savings & Schemes · Loans · Leases · Financial Statements · Settings & Exports
   - The page you're on is underlined.
   - Links a role can't use are hidden. Tellers don't see Statements or Settings, and only Super Admin and Manager see Field Batches. Each page still checks the role on the server.
   - It works in English and বাংলা, and is left out of printouts.
2. **The member list now shows money columns** for each member:
   - **Share:** share balance
   - **Savings:** general savings balance
   - **MSS/CESS/FDR:** money deposited in live schemes and FDRs
   - **Loan Due:** outstanding loan principal, shown in red
   - The list already had member no., photo, name (EN + বাংলা), passbook no., mobile, church, area and status, plus search, status and area filters, and 50 members per page. Clicking a member number or name opens the full profile.

**Files:**
- `src/components/backoffice-nav.tsx` (new): the menu
- `src/app/(backoffice)/layout.tsx`: shows the menu on every back-office page
- `src/modules/members/queries.ts`: new `memberBalances()`, which loads balances for the 50 members on the current page only
- `src/app/(backoffice)/members/page.tsx`, `member-directory.tsx`: the balance columns
- `locales/en.json`, `locales/bn.json`: menu and column labels

**Also fixed along the way:** a dashboard test from Phase 7.1 started failing after many runs, because each run adds test receipts on the same date with random scroll numbers. It now numbers them after the highest scroll already on that date (`src/lib/__tests__/dashboard-analytics.test.ts`). Only the test changed, not the app.

**How it was checked:** typecheck, lint, all 162 unit tests and a production build, plus browser tests (12 of 12 pass). One of them opens the menu, goes to Members, checks the balance columns, and clicks through to a member's profile.
