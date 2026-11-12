# Change Log

Every change made after the main build plan was finished. Newest first.

Each entry says **what changed**, **why**, **what you'll see**, **which files**, and **how it was checked**.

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
