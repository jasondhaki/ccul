# Change Log

Every change made after the main build plan was finished. Newest first.

Each entry says **what changed**, **why**, **what you'll see**, **which files**, and **how it was checked**.

---

## #4: Edit members, delete members, edit receipts (13-11-2026)

**What you asked for:** An edit option on every member profile, an option to delete a member, and a way to edit a daily collection receipt afterwards that correctly updates all the accounts.

**What changed:**

1. **Edit member.** Member profile → **✏️ Edit**. It opens the same form used for new members, already filled in.
   - Everything can be changed: names, dates, NID, phones, addresses, area, church, officer, photo, signature, notes and nominees. Nominee shares must still add up to 100%.
   - There's a new **Status** field (Active, Inactive, Suspended, Blacklisted, Closed, Deceased). Closed and Deceased stop new receipts. The closing date is filled in automatically.
   - The member number is locked, because the SH- and GS- account numbers are built from it.
   - Every edit is saved in the audit log with the old and new values.
2. **Delete member.** Member profile → **Delete**. It needs a reason and the Security PIN.
   - It only works for a member with no transactions at all, such as a duplicate or mistaken enrollment.
   - A member who ever had money in or out can't be deleted, because the books must keep their history. The screen says so and suggests setting the status to **Closed** instead.
   - The deletion is recorded in the audit log, including a copy of the member's details.
3. **Edit receipt.** Open a receipt → **✏️ Edit**. The counter screen opens with the receipt's rows already filled in. Change any amount, row, account, date, payment mode or even the member, then enter a reason and the Security PIN and save.
   - Behind the scenes, **one** database transaction cancels the original receipt (reversing every effect exactly) and posts the corrected one. Share, savings, MSS/CESS, FDR, loan and lease balances, installment schedules, liens, the GL and the passbook all update together. If anything fails, nothing changes.
   - The original stays on file marked **"Corrected by #new: reason"**. The new receipt says **"Correction of #old: reason"** and prints automatically.
   - It works even when the original payment closed a loan. The loan is reopened first, then the corrected amount is applied.
   - The usual rules still apply: no dates in a closed period, no overpaying a loan, no breaking a lien.
   - Only Super Admin and Manager can edit receipts, the same people who can reverse them.

**Questions for you:** items 22 to 24 in `owner-decisions.md` (who may edit or delete, and whether a corrected receipt may get a new number).

**Files:**
- `src/modules/members/service.ts`: `updateMember`, `deleteMember`
- `src/app/api/members/[id]/route.ts` (new): edit (PATCH) and delete (DELETE)
- `src/app/(backoffice)/members/[id]/edit/page.tsx` (new), `member-actions.tsx` (new), `profile-view.tsx`, `page.tsx`: Edit and Delete buttons and the edit page
- `src/app/(backoffice)/members/new/enrollment-form.tsx`: edit mode; `src/modules/members/queries.ts`: shared dropdown data
- `src/modules/collections/service.ts`: `correctReceipt` (reverse + re-post in one transaction)
- `src/app/api/receipts/[id]/correct/route.ts` (new); `collections/new/page.tsx`, `receipt-terminal.tsx`, `receipts/[id]/receipt-view.tsx`: edit-receipt screens
- `locales/en.json`, `locales/bn.json`: new labels in English and বাংলা

**How it was checked:**
- 3 new unit tests:
  - Editing a receipt that had paid off a loan reopens the loan and applies the corrected amount. Cash, savings and the GL move by exactly the corrected total.
  - A wrong PIN or an invalid correction leaves the original untouched, and a receipt can't be edited twice.
  - Member edit and delete rules work: nominee total, Bengali digits, a fresh member can be deleted, a member with history can't.
- All 171 unit tests, typecheck, lint and a production build pass.
- Browser test on a copy of the database: edited a member, tried to delete a member with history (refused), deleted a fresh member, and edited receipt #20930 from ৳200 to ৳250. Afterwards the GL balanced and every account's balance matched its ledger.

---

## #3: QA pass fixes (13-11-2026)

**What you asked for:** A hands-on test of the running system: click through every page as each role, fill in the forms, and fix what's broken.

**What I found and fixed:**

1. **Security PIN typed on a Bengali keyboard didn't work.** Typing ২৪৬৮১০ into the PIN box left it empty, so Reverse / Repossess / LPPF claim stayed greyed out. The server also rejected Bengali digits.
   - The PIN boxes on the receipt, loan and lease screens now convert ০–৯ to 0–9 as you type.
   - The server converts them too, so the credential vault "reveal" and other PIN checks also accept them.
2. **Error after reversing a receipt.** The browser logged React error #418 because of how the print page-size style was written. Fixed in the receipt print component. The receipt itself was always reversed correctly.
3. **Over-limit savings withdrawal was only caught at the end.** The clerk had to verify the signature first, then the server refused the voucher. The form now shows "Amount exceeds the maximum withdrawable balance" before the signature window opens. The server check is unchanged.
4. **Voucher form with one account:** when the member has only one eligible account, it is now picked for you. If an account is still missing, the error now says "Account: This field is required" instead of just "This field is required".
5. **New member form:** required fields now show a red `*` (including the nominee name, relationship, share % and address), so clerks know before pressing Save.
6. **Sample data:** in the demo data, some passbooks showed a wrong running balance because mid-month deposits and withdrawals were posted out of date order. The seed now posts them by date. This only affects demo data created by `prisma/seed.ts`, not real records.

**Checked and working, no change needed:** every page loads without errors for all 4 test roles (195 page visits), every API route requires login, wrong PIN is rejected, a receipt can't be reversed twice (409), and the GL balances.

**Files:**
- `src/lib/step-up.ts`: server accepts Bengali PIN digits
- `src/app/(backoffice)/collections/receipts/[id]/receipt-view.tsx`, `loans/[id]/loan-detail.tsx`, `leases/[id]/lease-detail.tsx`: PIN boxes
- `src/components/receipt-print.tsx`: React #418 fix
- `src/app/(backoffice)/vouchers/new/voucher-form.tsx`: early over-limit check, single-account pre-select, clearer message
- `src/app/(backoffice)/members/new/enrollment-form.tsx`: required markers
- `prisma/seed.ts`: date-ordered demo postings
- `src/lib/__tests__/credentials-vault.test.ts`: new check for a Bengali-keyboard PIN

**How it was checked:** schema check, typecheck, lint, all 168 unit tests and a production build pass. Browser tests on a copy of the database: member registration, receipt posting and reversal (with a Bengali PIN), and the withdrawal voucher, including the over-limit block. The only error the browser logged was the expected 401 response for the wrong-PIN attempt.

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
