# 07 — Phased Implementation Plan & Execution Checklist
## Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)

> **Claude Code Context Directive:**
> Load this file at the **start** and **end** of every coding session. Identify the next unchecked (`[ ]`) atomic task, load ONLY the companion specification file(s) listed for that phase, implement the feature completely without placeholders or mock stubs, run the mandatory verification commands, and update `[ ]` to `[x]` before moving to the next task.

---

## 1. Execution Protocol for Claude Code

1. **One Atomic Sub-Phase at a Time:** Never attempt to build the entire application in a single pass. Complete one sub-phase (`1.1`, `1.2`, etc.), verify it, mark `[x]`, and report progress.
2. **Zero Placeholders or Stubs:** Every calculation function, API route, Prisma transaction, and UI screen must be production-complete. Never leave `// TODO: implement later` comments in financial or accounting logic.
3. **Mandatory Verification Gate Before Marking `[x]`:**
   Before changing any task from `[ ]` to `[x]`, you **must** execute and pass:
   * `npx prisma validate` (whenever `prisma/schema.prisma` is touched)
   * `npx tsc --noEmit` (zero TypeScript compilation errors)
   * `npx vitest run` (all unit and integration tests green, with $100\%$ pass rate on financial math)
4. **Context Hygiene:** Only load the specific `/docs/0X-*.md` file(s) referenced in the active phase header to keep context sharp and prevent hallucination.

---

## 2. Master Phased Dependency Checklist

### Phase 1: Foundation, Database Schema, Seed Engine & Financial Math (`[x]`)
**Required Context Files:** `docs/01-domain-and-financial-rules.md`, `docs/02-database-and-ledger-schema.md`, `docs/06-architecture-and-infra.md`

* [x] **1.1 Project Scaffolding & Strict Environment Setup**
  * Initialize Next.js 15+ (App Router, TypeScript `strict: true`, Tailwind CSS, `shadcn/ui`, `lucide-react`, `recharts`, `decimal.js`, `zod`, `react-hook-form`, `@tanstack/react-query`, `exceljs`, `@react-pdf/renderer`, `qrcode.react`, `node-cron`).
  * Configure `Inter` and `Noto_Sans_Bengali` fonts in `src/app/layout.tsx` with `tabular-nums` utility classes.
  * Implement `src/env.ts` with strict Zod validation for `DATABASE_URL`, `AUTH_SECRET`, `VAULT_MASTER_KEY` ($64$ hex chars), and SMS/Storage variables.
* [x] **1.2 Prisma Schema & PostgreSQL Immutability Triggers**
  * Create `prisma/schema.prisma` with the exact production schema from `docs/02-database-and-ledger-schema.md` (all monetary fields `@db.Decimal(15, 2)`).
  * Create initial migration plus custom SQL migration `0001_immutable_ledger_triggers` enforcing `BEFORE DELETE` and `BEFORE UPDATE` immutability triggers on `JournalEntry`, `JournalLine`, `SubLedgerTransaction`, `CollectionReceipt`, and `PaymentVoucher`.
  * Create singleton Prisma client in `src/lib/db.ts`.
* [x] **1.3 Pure Financial Math, Formatting & Bilingual Utilities (100% Unit Tested)**
  * Implement `src/lib/money.ts` (`Decimal.js` wrappers with `precision: 28`, `ROUND_HALF_UP`, Poisha conversion, and zero-float assertions).
  * Implement `src/lib/formatters.ts`:
    * `normalizeBengaliDigits()` converting `০`–`৯` to ASCII `0`–`9` on input.
    * `formatBdt()` formatting numbers in South Asian **Lakh / Crore** grouping (`৳ 12,50,000.00` / `৳ ১২,৫০,০০০.০০`).
    * `formatDateBd()` strictly formatting dates as `DD-MM-YYYY`.
  * Implement `src/lib/number-to-words.ts` converting any Decimal BDT amount into both English (`"Three Thousand Two Hundred Forty Taka Only"`) and Bengali (`"তিন হাজার দুইশত চল্লিশ টাকা মাত্র"`).
  * Implement `src/lib/interest-calculator.ts`:
    * General Savings 5th-to-last-day of month minimum balance rule ($M_m = \min_{d \in [5, T_m]} B(d)$) and bi-annual simple interest formula ($I = \sum M_m \times \frac{r}{12}$).
    * MSS ($5/10\text{ yr}$) and CESS ($14/21\text{ yr}$) compound interest + bonus calculator, bylaw slab lookup mode, and premature encashment rules.
    * Loan calculator supporting both `REDUCING_BALANCE` and `FLAT_RATE` schedules, Friday/Holiday due-date shifting, final-installment rounding adjustment ($\sum P_i = P$), and early settlement rebate math.
    * Asset Lease (*Ijara*) schedule generator (`netFinancedAmount`, `totalMarkupProfit`, `rentalAmount`, `buyoutResidualAmount`).
  * Write comprehensive Vitest unit tests in `src/lib/__tests__/financial-engine.test.ts` verifying every formula and edge case.
* [x] **1.4 Bilingual (`EN` / `বাংলা`) Context & Dictionaries**
  * Create `/locales/en.json` and `/locales/bn.json` covering all navigation labels, the 15 physical receipt codes (`01`–`15`), form fields, financial statement heads, and validation messages.
  * Build `LanguageProvider` and header toggle `[ EN | বাংলা ]` with instant switching (persisted to `NEXT_LOCALE` cookie and DB) and zero React Hook Form state loss.
* [x] **1.5 Comprehensive Database Seeder (`prisma/seed.ts`)**
  * Seed `SystemSetting` with official **Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)** metadata (`70-D/1, Indira Road`, Reg `164/2001`, Amended `69/2010`, Phone `01731402777`).
  * Seed all Chart of Accounts heads (`GlAccount` codes `1010` through `5090`).
  * Seed `SchemeProductConfig` slabs for $5\text{-yr}$ & $10\text{-yr}$ MSS and $14\text{-yr}$ & $21\text{-yr}$ Child Education Savings.
  * Seed `HolidayCalendar` (Fridays + major Bangladesh public & Christian holidays).
  * Seed default staff accounts (`SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT`, `TELLER`, `FIELD_OFFICER`, `AUDITOR`) and Parish `AreaCenter` zones (e.g., Tejgaon Parish, West Rajabazar, Indira Road).
  * Seed realistic sample members, Share/Savings/MSS/CESS/FDR/Loan/Lease accounts, and historical `CollectionReceipt` and `PaymentVoucher` records spanning daily, weekly, monthly, quarterly, and yearly horizons so the Dashboard is immediately populated.

---

### Phase 2: Authentication, RBAC, Scope Isolation & Access Credentials Vault (`[x]`)
**Required Context Files:** `docs/03-auth-and-credentials.md`, `docs/02-database-and-ledger-schema.md`

* [x] **2.1 Auth.js (NextAuth v5) & Instant Session Revocation**
  * Configure Auth.js v5 Credentials provider in `src/auth.ts` with `bcrypt` ($12$ rounds) password verification and JWT `tokenVersion` checking.
  * Build bilingual Login screen (`/login`) and route protection in `src/middleware.ts` separating `(backoffice)` and `(field-mobile)` route groups.
  * Persist the `[ EN | বাংলা ]` toggle to `User.preferredLanguage` for the signed-in user (cookie persistence shipped in 1.4).
* [x] **2.2 RBAC Guards, Field Officer Scope Isolation & Audit Logger**
  * Implement `src/lib/rbac.ts` (`requireRole()`, `buildMemberScopeWhere()`, `buildReceiptScopeWhere()`, and `closedThroughDate` fiscal lock guard).
  * Implement `src/lib/audit.ts` transactional audit writer with automatic secret redaction (`sanitizeForAudit()`).
  * Build Staff Management UI (`/accounting/settings/staff`) supporting atomic staff suspension/termination (`tokenVersion` increment + automatic member portfolio reassignment).
* [x] **2.3 AES-256-GCM Access Credentials Vault (`src/modules/credentials`)**
  * Implement `src/lib/crypto.ts` using native `aes-256-gcm` with random 12-byte IV and 16-byte authentication tag verified against `VAULT_MASTER_KEY`.
  * Build API routes:
    * `GET /api/credentials` (returns masked metadata `"••••••••••••"` only; zero plaintext).
    * `POST /api/credentials` & `PATCH /api/credentials/[id]` (encrypts/rotates secret).
    * `POST /api/credentials/[id]/reveal` (verifies role, validates 6-digit Security PIN or password, writes synchronous `CREDENTIAL_REVEALED` row to `AuditLog`, and returns uncached plaintext).
  * Build **Screen 5: Credential Vault Manager UI** (`/accounting/credentials-vault`) with category filters, copy-username button, step-up PIN modal, 30-second auto-remasking countdown timer, and inline access history log.

---

### Phase 3: Parishes/Areas, Member Enrollment, Nominees & Printable CR80 ID Card (`[x]`)
**Required Context Files:** `docs/01-domain-and-financial-rules.md`, `docs/02-database-and-ledger-schema.md`, `docs/05-ui-ux-and-views.md`

* [x] **3.1 Parish / Area Center Management**
  * Build CRUD service and UI for `AreaCenter` (`মণ্ডলী` / Parish zones) and Field Officer assignment.
* [x] **3.2 Member Enrollment, KYC Validation & Default Accounts**
  * Implement `src/lib/validations/kyc.ts` enforcing BD mobile regex (`^01[3-9]\d{8}$`), 10/13/17-digit NID/Birth Cert validation, and $1$–$3$ Nominees summing strictly to $100.00\%$ (`sharePercentage`).
  * Build `POST /api/members` atomic transaction that creates the `Member`, `Nominee` records, default `ShareAccount` (`SH-XXXX`), and default `SavingsAccount` (`GS-XXXX`).
  * Build Member Enrollment UI (`/members/new`) with bilingual name inputs (`fullNameEn`, `fullNameBn`), Parish selector (`churchName`), browser webcam/file photo uploader (passport $3.5\text{cm} \times 4.5\text{cm}$ crop), Specimen Signature (`নমুনা স্বাক্ষর`) uploader, and dynamic Nominee share builder.
* [x] **3.3 Member Directory, 360° Profile & Printable CR80 ID Card**
  * Build fast Member Search Directory (`/members`) and global `Ctrl + K` Omni-Search command palette (`< 50ms` lookup via `GET /api/members/lookup`).
  * Build **Screen 3: Member 360° Profile Page** (`/members/[id]`) with the 6 unified tabs (Overview, Nominees, Share & Savings, Loans & Leases, Guarantor & Lien Exposure, and Chronological Digital Passbook).
  * Build Printable CR80 ID Card view (`/members/[id]/id-card`) with `@page { size: 85.6mm 54mm; margin: 0; }`, Front (Logo, Photo, Name, Member No, Parish, Blood Group, Specimen Signature, Authorized Signature) and Back (Address, Emergency Phone, QR Code, Return-If-Found notice).

---

### Phase 4: Core Double-Entry Ledger, 15-Code Receipt Terminal & Vouchers (`[x]`)
**Required Context Files:** `docs/01-domain-and-financial-rules.md`, `docs/04-workflows-and-api.md`, `docs/05-ui-ux-and-views.md`

* [x] **4.1 Core ACID Double-Entry & Sub-Ledger Transaction Engine (`src/modules/ledger`)**
  * Implement pessimistic row-level locking helper `lockAccountForUpdate()` (`SELECT ... FOR UPDATE`).
  * Implement `postJournalEntryInsideTx()` enforcing $\sum \text{Debit} === \sum \text{Credit}$ and updating `GlAccount.currentBalance`.
  * Implement `postSubLedgerTx()` recording immutable passbook rows with exact `balanceAfter`.
* [x] **4.2 The 15-Code Collection Receipt Processor & Waterfall Allocator (`src/modules/collections`)**
  * Implement `POST /api/receipts` atomic pipeline handling all 15 receipt codes (`01` through `15`), `subTypeKey` disambiguation for compound rows (`10`, `11`, `12`, `13`, `14`), sequential `receiptNumber` & daily `scrollNumber` generation, `SavingsDailyBalance` upsert on Code `07`, and chronological waterfall schedule allocation (`Fines -> Interest -> Principal`) on Codes `02`, `03`, `08`, `13`, `14`.
  * Implement `POST /api/receipts/[id]/reverse` (PIN-gated Receipt Reversal / Void workflow that restores sub-account balances, reopens schedule rows, and posts an offsetting `REVERSAL` `JournalEntry`).
* [x] **4.3 Screen 2: Digital 15-Code Collection Receipt Terminal UI (`/collections/new`)**
  * Build the paper-mirror collection form matching CMCCUL's physical receipt (`pp.jpeg`) side-by-side with the live Member 360° Quick Summary Card.
  * Implement full **10-Key Numpad Keyboard Navigation** (`Enter` on Member No fetches profile & focuses Row `01`; `Enter`/`Down Arrow` moves down rows `01`–`15`; `Up Arrow` moves up; `F9` triggers `[⚡ Quick Fill Due Amounts]`; `Ctrl + Enter` saves and triggers print).
  * Implement multi-account dropdowns in the `হিসাব নং` column and `[+ Split]` row duplication for members with multiple MSS/CESS accounts.
  * Build Printable Receipt templates (`@media print`) supporting both **A5 Dual-Copy (Office Copy + Member Copy)** and **$80\text{mm}$ Thermal POS** layouts with bilingual headers and signature lines (`জমাদানকারীর স্বাক্ষর`, `আদায়কারীর স্বাক্ষর`, `ব্যবস্থাপক`).
* [x] **4.4 Daily Cash Scroll (`দৈনিক স্ক্রল বহি`) & Payment Vouchers (`/vouchers`)**
  * Build Daily Cash Scroll Matrix (`/collections/scroll`) displaying rows of receipts by `scrollNumber` against columns `01`–`15` with sticky column totals.
  * Build `POST /api/vouchers` and `/vouchers/new` UI for `SAVINGS_WITHDRAWAL`, `SHARE_REFUND`, `TERM_MATURITY_PAYOUT`, `FDR_ENCASHMENT`, `OFFICE_EXPENSE`, and `BANK_CONTRA`.
  * Implement the mandatory **Specimen Signature Verification Modal (`নমুনা স্বাক্ষর`)** that pops up and requires verification before any member withdrawal or encashment voucher can be submitted.

---

### Phase 5: Savings Schemes (General, MSS, CESS, FDR), Loans, Leases & Guarantor Liens (`[x]`)
**Required Context Files:** `docs/01-domain-and-financial-rules.md`, `docs/04-workflows-and-api.md`, `docs/05-ui-ux-and-views.md`

* [x] **5.1 General Savings Bi-Annual Interest Engine (June 30 & Dec 31)**
  * Build `/savings/biannual-interest` screen and `POST /api/savings/biannual-interest` (`PREVIEW` and `POST` modes).
  * Compute $\min_{d \in [5, T_m]} B(d)$ for each month in `JAN_JUN` or `JUL_DEC` from `SavingsDailyBalance`, preview member-by-member interest table, and post compound `JournalEntry` (`Debit 5010`, `Credit 2020`) + `SavingsInterestPosting` records in one click.
* [x] **5.2 Monthly Savings (MSS 5/10Y), Child Education (CESS 14/21Y) & FDR Module**
  * Build `/savings/open-scheme` and `POST /api/savings/term-deposits` with pre-generated `TermInstallmentSchedule` rows ($60, 120, 168,$ or $252$ months due on the $10\text{th}$ of each month).
  * Enforce strict CESS Child Age validation ($1\text{ day} \le \text{Age} \le 12\text{ years}$ at enrollment) and mandatory Birth Registration Certificate / School Admission document upload via `src/lib/storage.ts`.
  * Build `/savings/open-fdr`, `POST /api/savings/fdr`, and Printable A4 **Official FDR Certificate (`স্থায়ী আমানত সনদপত্র`)**.
* [x] **5.3 Cooperative Loans (`Rin`), Guarantor Lien Locking & LPPF Settlement**
  * Build Loan Application (`/loans/apply`) and `POST /api/loans/apply` supporting `GENERAL_LOAN`, `MSS_BACKED_LOAN` ($\ge 36$ paid installments check), `FDR_BACKED_LOAN` (up to $90\%$ of FDR), and `EMERGENCY_LOAN`.
  * Build Guarantor Pledge & Lien Calculator verifying $\sum \text{GuarantorPledges} + \text{OwnPledgedFunds} \ge \text{LoanPrincipal}$.
  * Build Approval & Atomic Disbursement (`POST /api/loans/[id]/disburse`) that locks `lienLockedAmount` on guarantor `ShareAccount`/`SavingsAccount` (or `FdrAccount.lienLockedForLoan`), generates `LoanRepaymentSchedule`, deducts upfront fees/LPPF, and issues the disbursement `PaymentVoucher`.
  * Build automatic Guarantor Lien release upon loan settlement (`principalOutstanding == 0`) and the **LPPF Death/Disability Claim Write-Off** workflow (`Debit 2050`, `Credit 1040`).
* [x] **5.4 Asset Lease / Hire Purchase (`Ijara`) Contract Engine**
  * Build Lease creation and disbursement workflows (`src/modules/leases`) tracking `assetName`, `serialOrChassisNo`, `registrationNo`, `assetCost`, `downPayment`, `totalMarkupProfit`, `rentalSchedule`, and `ownershipStatus` (`SAMITI_OWNED` $\rightarrow$ `TRANSFERRED_TO_MEMBER` or `REPOSSESSED`).
  * Build Printable A4 **Asset Ownership Transfer Certificate (`মালিকানা হস্তান্তর সনদ`)** unlocked when $100\%$ of lease rentals and buyout fees are paid.

---

### Phase 6: Two-Stage Mobile Field Collections, Batch Reconciliation & Cron Jobs (`[ ]`)
**Required Context Files:** `docs/04-workflows-and-api.md`, `docs/05-ui-ux-and-views.md`, `docs/06-architecture-and-infra.md`

* [ ] **6.1 Mobile Field Officer Interface (`(field-mobile)` Route Group)**
  * Build the thumb-friendly mobile layout (`/field/due-list`, `/field/collect/[memberId]`, `/field/my-batch`) with $\ge 48\text{px}$ touch targets and strict server-side area/officer scope isolation.
  * Build 2-Tap Quick *Kisti* Collection bottom sheet staging `CollectionBatchItem` rows with client-generated UUID `idempotencyKey` and Provisional Field Receipt generation (`অস্থায়ী মাঠ আদায় স্লিপ`).
  * Build Officer End-of-Day Batch Submission (`OPEN` $\rightarrow$ `SUBMITTED`).
* [ ] **6.2 Manager End-of-Day Batch Reconciliation Desk (`/collections/batches`)**
  * Build split-screen reconciliation desk with physical note denomination calculator ($1000, 500, 200, 100, 50, 20, 10\text{ BDT}$), discrepancy flagging (`DISCREPANCY`), and atomic **Approve & Post Batch** (`POST /api/collections/batches/[batchId]/verify`) that commits all items to `CollectionReceipt`, `SubLedgerTransaction`, and `JournalEntry` in a single `prisma.$transaction()`.
* [ ] **6.3 Automated Background Cron Jobs & Bangladeshi Bulk SMS Gateway**
  * Implement `src/lib/sms-gateway.ts` (SSL Wireless / MimSMS / GreenWeb / BulkSMSBD + Console Mock) and Nodemailer email dispatcher.
  * Implement `src/jobs/scheduler.ts` + manual Admin trigger controls for:
    1. **23:55 Daily:** EOD `SavingsDailyBalance` snapshot + missing-day self-healing backfill.
    2. **11th of Month (00:05):** Holiday-aware Grace Period check & idempotent Late Fee Assessment (`PenaltyAssessmentLog` for Codes `05`, `06`, `09`) + `consecutiveMissedCount` increment.
    3. **11th of Month (09:00):** Automated Defaulter Detection (`consecutiveMissedCount >= 3` $\rightarrow$ status `DEFAULTER`), bilingual SMS/Email dispatch to member (and to Guarantors at $4$ months), and Printable **Defaulter Notice Letter (`তাগিদ পত্র`)**.
    4. **June 30 & Dec 31 (18:00):** Bi-Annual General Savings Interest draft batch generation.

---

### Phase 7: Multi-Horizon Analytics Dashboard, Financial Statements & Backups (`[ ]`)
**Required Context Files:** `docs/04-workflows-and-api.md`, `docs/05-ui-ux-and-views.md`, `docs/06-architecture-and-infra.md`

* [ ] **7.1 Screen 1: Executive Multi-Horizon Analytics Dashboard (`/`)**
  * Build `GET /api/dashboard/analytics` aggregating **Daily, Weekly, Monthly, Quarterly, and Yearly** collections, disbursements, net cashflow series, and Receipt Code (`01`–`15`) breakdowns.
  * Build the Home Dashboard UI with the 5 Collection Horizon KPI cards, 4 Portfolio Health cards, interactive Recharts `ComposedChart` (Collections vs. Withdrawals/Loans + Net Cashflow line), Receipt Code `01`–`15` Donut/Progress chart, Recent 10 Receipts table, and Urgent Defaulter & Maturity Watchlist panel.
* [ ] **7.2 Double-Entry Financial Statements & Statutory Year-End Closing Wizard**
  * Build `/accounting` financial statement generators and printable A4 views for:
    1. **Cash Book (`ক্যাশ বহি`)** & **Bank Ledger (`ব্যাংক লেজার`)**
    2. **Receipt & Payment Account (`প্রাপ্তি ও প্রদান হিসাব`)**
    3. **Income & Expenditure Statement (`আয়-ব্যয় হিসাব`)**
    4. **Trial Balance (`রেওয়ামিল`)** (asserting $\sum \text{Debit} === \sum \text{Credit}$)
    5. **Balance Sheet (`উদ্বৃত্তপত্র`)** (asserting $\text{Assets} === \text{Liabilities} + \text{Equity}$)
  * Build the **Statutory Year-End Financial Closing Wizard** (`/accounting/year-end-close`) that allocates Net Surplus ($15\%$ to `3010 - Statutory Reserve Fund`, $3\%$ to `2080 - Co-operative Development Fund`, remainder to `3020 - Retained Earnings`) and sets `SystemSetting.closedThroughDate`.
* [ ] **7.3 Encrypted Database Backups, Excel Exports & End-to-End Verification**
  * Build `scripts/backup-db.ts` (`pg_dump` + `gzip` + `AES-256-GCM`) and wire the one-click **`[💾 Download Encrypted Backup]`** button in `/accounting/settings`.
  * Build `exceljs` one-click `.xlsx` exports for Full Member & Share Directory, Active MSS/CESS/FDR Register, Active Loans & Defaulters Register, and Monthly General Ledger Workbook.
  * Build Printable A4 Landscape **Daily Field Collection Sheet (`দৈনিক মাঠ আদায় শীট`)**.
  * Run full Playwright E2E and Vitest verification suite across all 7 modules, keyboard shortcuts (`F2`, `F4`, `F8`, `F9`, `Ctrl+K`, `Ctrl+Enter`), print layouts, and `EN` / `বাংলা` toggling.