# Change Log

Every change made after the main build plan was finished. Newest first.

Each entry says **what changed**, **why**, **what you'll see**, **which files**, and **how it was checked**.

---

## #9: Server now really starts by itself after a restart (15-11-2026)

**What you asked for:** "the server turns off everytime I shut down my pc... make it start up everytime I turn on my pc".

**What was wrong:** change #6 wrote the start-up scripts but the Windows scheduled task was never actually registered on this PC, so nothing ran at logon. It is now registered ("CMCCUL Server" in Task Scheduler) and was tested by starting it once: the app came up on port 3123 and answered at https://master-pc.tail430847.ts.net. No app code changed.

**Note:** it starts when you **log in** to Windows, not at the power button. Allow about a minute after login (Docker and the database start first).

## #8: CESS separated from DPS, on screen and in the accounts (14-11-2026)

**What you asked for:** "separate the CESS from the DPS... it's a separate scheme". You chose to separate both the screens and the ledger heads.

**What you'll see:**
- **Savings** now has two separate cards, **Open DPS** and **Open CESS**, and each one lists only its own products.
- The Excel register has separate **DPS** and **CESS** sheets. Only the CESS sheet has the child column.
- **Balance sheet, trial balance and GL ledger:** new heads **2035 Child Education Savings (CESS) Liability** and **5025 CESS Interest & Bonus Expense**. 2030 and 5020 are now DPS only.

**How the money moves now:** a CESS deposit (receipt code 08) credits 2035 instead of 2030. A CESS maturity or encashment voucher debits 2035 and 5025. DPS is unchanged (2030 / 5020).

**Existing balances:** CESS money already recorded under 2030 was moved to 2035 by one balanced reclass journal, **JV-2026-00382** (14-11-2026), made by `scripts/split-cess-ledger.ts`. Nothing was deleted or edited. Afterwards, 2030 = ৳1,91,800.00 (DPS accounts) and 2035 = ৳38,700.00 (CESS accounts), each matching its accounts exactly, and the books still balance. The script is safe to run again: it only posts if something is left to move.

**Still shown together, on purpose:** receipt row 08 (the paper receipt has one row for both), the field sheet's "(10)" column, the "scheme due" figure on field due lists, and the penalty-run counts. These are daily totals for collecting money, not separate products.

**Files:** `src/lib/chart-of-accounts.ts`, `src/lib/receipt-codes.ts`, `src/modules/vouchers/service.ts`, `src/modules/dashboard/service.ts`, `src/modules/exports/service.ts`, `src/app/(backoffice)/savings/page.tsx`, `src/app/(backoffice)/savings/open-scheme/page.tsx` + `open-scheme-form.tsx`, `prisma/seed.ts`, `locales/en.json`, `locales/bn.json`, `scripts/split-cess-ledger.ts` (new), tests `reference-data.test.ts`, `backup-exports.test.ts`.

**How it was checked:** the reclass was first run twice on a copy of the live database (the second run correctly posted nothing) and the ledger heads were compared with account totals. Typecheck and all 171 unit tests pass, with new checks that a DPS deposit posts to 2030 and a CESS deposit to 2035.

---

## #7: Monthly Savings Scheme is now called DPS (14-11-2026)

**What you asked for:** "there's FDR... I also need DPS... add it". CMCCUL's DPS is the same product the system called the Monthly Savings Scheme (MSS / মাসিক সঞ্চয় প্রকল্প): a fixed monthly deposit for 5 or 10 years that pays a maturity amount. You confirmed it is the same thing, so it was **renamed, not duplicated**.

**What you'll see:** "DPS" / "ডিপিএস" in place of "MSS" on menus, the Open Scheme page and its product list, receipt code 08, member profiles, the dashboard, loan types (DPS-backed loan), reports and the Excel register (now `CMCCUL-DPS-CESS-FDR.xlsx`). New DPS accounts are numbered `DPS-<member no>-A`; accounts already opened keep their `MSS-…` numbers.

**Unchanged:** interest, maturity, fines, the general ledger and all past records. Internal codes (`MONTHLY_SAVINGS_SCHEME`, `MSS_DEPOSIT`, product codes like `MSS-5Y-500`) keep their names, so nothing already saved needed changing.

**Files:** `locales/en.json`, `locales/bn.json`, `src/modules/dashboard/service.ts`, `src/modules/exports/service.ts`, `src/modules/savings/schemes.ts`, `src/app/(backoffice)/savings/open-scheme/page.tsx`, `prisma/seed.ts` (product names), two tests. The 10 DPS product names already in the live database were renamed the same way.

**How it was checked:** typecheck and all 171 unit tests pass.

---

## #6: Temporary go-live over Tailscale, starting automatically with Windows (13-11-2026)

**What you asked for:** Make the system reachable for staff until it moves to a dedicated server and domain (Tailscale chosen), and start it automatically with Windows.

**The address:** **https://master-pc.tail430847.ts.net**
- It only works on devices signed in to your Tailscale network (this PC and your tablet so far). It is not on the public internet.
- To add a staff device: install Tailscale on it and sign in to (or invite it to) the same Tailscale account.

**What was set up on this PC:**
- `tailscale serve`: passes https traffic from that address to the app on port 3123. It stays on after a restart.
- `.env`: `NEXTAUTH_URL` is now that address, so login redirects go there and the login cookie is a secure one.
- The `cmccul-pg` database container now restarts by itself whenever Docker starts.
- A Windows scheduled task, **"CMCCUL Server"**, runs `scripts/start-server.ps1` when you log in to Windows. The script:
  - waits for Docker and the database
  - starts the app
  - restarts the app automatically if it ever stops
  - writes its output to `logs/server.log`
- To install the task on another PC: `powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1`. To remove it: `Unregister-ScheduledTask -TaskName "CMCCUL Server"`.

**Keep in mind:**
- The app only runs while this PC is on, logged in to Windows and **not asleep**.
- After changing the code, run `npx next build`, then restart the task (or log out and back in) so it uses the new build.

**How it was checked:** I logged in as `manager` through the Tailscale address. The login redirected back to that address with a secure session, and the member list loaded. I then restarted the scheduled task and checked again: the log showed the app starting, and the address returned 200.

---

## #5: Option to clear out the demo data (13-11-2026)

**What you asked for:** Keep the demo data for now, but have a way to clear it all out when you're ready for real data.

**How to use it** (with the app stopped):

```
npm run db:clear-demo -- --yes-delete-all-members
```

- Without the `--yes-delete-all-members` part it refuses and just explains what it would do.
- **It takes an encrypted backup first** (in the `backups` folder), so the wipe can be undone with `scripts/backup-db.ts --decrypt` and `pg_restore`.
- **Clears:** all members, nominees and accounts (share, savings, MSS/CESS, FDR, loans, leases), receipts, vouchers, journals, sub-ledgers, field batches, the SMS log, penalty and interest records, and uploaded member photos, signatures and documents.
- **Keeps:**
  - staff accounts
  - areas
  - the chart of accounts, with every balance reset to ৳0
  - holidays, scheme products and system settings (the closed-period lock is removed)
  - the credential vault
  - the audit log, which gets a "DEMO_DATA_CLEARED" entry
- Receipt and voucher numbering continues from where it is now, so numbers never repeat.

**Before real data:** each staff member should also get their own password and Security PIN. The demo ones (`Cmccul@2026` / `246810`) are written in the code.

**Files:** `scripts/clear-demo-data.ts` (new), `package.json` (`db:clear-demo` command).

**How it was checked:** I ran it on a throwaway copy of the test database (331 members, 408 receipts). Without the flag it refused. With the flag it took the backup, then left 0 members, receipts and journals, kept all 316 users and 41 GL accounts with zero balances, and recorded the audit entry. Typecheck and lint pass.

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
