# CMCCUL Core Banking & Samiti Management System — Claude Code Operating Manual

> **System Identity:** Christian Mitobayee Co-operative Credit Union Ltd. (খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ — CMCCUL)
> **Registered Office:** 70-D/1, Indira Road (West Rajabazar), Sher-e-Bangla Nagar, Dhaka-1207 | **Phone:** `01731402777` | **Reg No:** `164/2001` (Amended: `69/2010`)

---

## 1. Context Loading Strategy (Preventing Context Degradation)

Do **NOT** load all documentation files into context at once. Before writing or modifying any code:
1. Read `docs/07-implementation-plan.md` first to identify the current active unchecked (`[ ]`) atomic task.
2. Load **ONLY** the specific specification file(s) required for that task from `/docs`:

| Specification File | When to Load into Context |
| :--- | :--- |
| **`docs/domain_and_financial_rules.md`** | When building `src/lib/money.ts`, `src/lib/interest-calculator.ts`, 15-code receipt mappings, savings/MSS/CESS/FDR maturity math, loan/lease amortization schedules, guarantor lien calculations, or penalty/defaulter rules. |
| **`docs/database_and_ledger_schema.md`** | When editing `prisma/schema.prisma`, SQL migrations, PostgreSQL immutability triggers, `prisma/seed.ts`, Chart of Accounts (`1010`–`5090`), or Prisma repository queries. |
| **`docs/auth_and_credentials_specification.md`** | When building Auth.js (NextAuth v5), RBAC guards (`src/lib/rbac.ts`), Field Officer area/row isolation, the AES-256-GCM Credential Vault (`src/lib/crypto.ts`), staff suspension/portfolio reassignment, or `src/lib/audit.ts`. |
| **`docs/workflows_and_api_specification.md`** | When building Next.js Route Handlers (`src/app/api/**`), Server Actions, loan/lease state machines, waterfall *kisti* allocation, two-stage Field Officer batch reconciliation, receipt reversals, or `node-cron` jobs (`src/jobs/scheduler.ts`). |
| **`docs/ui_ux_and_views_specification.md`** | When building desktop `(backoffice)` or mobile `(field-mobile)` UI screens, the 15-code `pp.jpeg` Collection Receipt terminal, 10-key numpad navigation, Recharts analytics, `[ EN \| বাংলা ]` localization, or `@media print` templates. |
| **`docs/architecture_and_infrastructure_specification.md`** | When scaffolding the project, configuring `package.json`, validating `src/env.ts`, wiring the Bangladeshi Bulk SMS gateway (`src/lib/sms-gateway.ts`), handling private KYC uploads (`src/lib/storage.ts`), or building `pg_dump` backups and Excel (`.xlsx`) exports. |
| **`docs/implementation_plan.md`** | Load at the **beginning** and **end** of every coding session to track progress and update `[ ]` to `[x]` after verification passes. |

---

## 2. Non-Negotiable Engineering & Accounting Guardrails

### 2.1 Zero Floating-Point Money
* **NEVER** use native JavaScript `number` floats (`+`, `-`, `*`, `/`, or `Math.round`) for BDT or Poisha calculations.
* Store all monetary columns in PostgreSQL/Prisma strictly as `@db.Decimal(15, 2)` and rates/percentages as `@db.Decimal(5, 2)`.
* Perform all arithmetic exclusively through `Decimal.js` (`precision: 28`, `Decimal.ROUND_HALF_UP`) in `src/lib/money.ts`.
* When generating $N$ loan or lease installments for principal $P$, adjust the final installment ($P_N = P - \sum_{i=1}^{N-1} P_i$) so that $\sum_{i=1}^{N} P_i = P_{\text{disbursed}}$ with zero rounding drift.

### 2.2 Append-Only Immutable Double-Entry & Sub-Ledger
* **NEVER** execute `DELETE` or ad-hoc balance `UPDATE` queries on `JournalEntry`, `JournalLine`, `SubLedgerTransaction`, `CollectionReceipt`, or `PaymentVoucher`.
* Every financial balance mutation MUST execute inside a single `prisma.$transaction()` block that:
  1. Acquires a pessimistic row lock (`SELECT ... FOR UPDATE`) on the target account row before reading its balance.
  2. Inserts an immutable row into `SubLedgerTransaction` with the exact `balanceAfter`.
  3. Inserts a balanced double-entry `JournalEntry` where $\sum \text{Debit} = \sum \text{Credit}$.
  4. Updates the cached balance on the parent account (`ShareAccount`, `SavingsAccount`, `TermDepositAccount`, `FdrAccount`, `LoanAccount`, `LeaseAccount`, `GlAccount`).
* Accounting mistakes may **only** be corrected via the PIN-gated Reversal workflow (`POST /api/receipts/[id]/reverse`), which marks the original record `REVERSED` and posts an offsetting `REVERSAL` journal entry and sub-ledger transaction.
* Reject any financial transaction dated on or before `SystemSetting.closedThroughDate` with HTTP `422`.

### 2.3 The 15-Code Physical Receipt Engine & Keyboard-First UX
* The Counter Collection Terminal (`/collections/new`) must visually mirror CMCCUL's physical receipt (`রশিদ`) row-for-row across Codes `01` through `15` alongside the live Member 360° Quick Summary Card.
* Support full 10-key numpad navigation: `Enter` on `Member No` fetches member details in $< 50\text{ ms}$ and focuses Row `01`; `Enter`/`Down Arrow` advances through rows `01`–`15`; `F9` triggers `[⚡ Quick Fill Due Amounts]`; `Ctrl + Enter` atomically saves and triggers print.
* Disambiguate compound receipt rows (`10`, `11`, `12`, `13`, `14`) via `subTypeKey` and support `[+ Split]` row duplication when a member pays into multiple MSS/CESS accounts on the same receipt.
* Enforce mandatory **Specimen Signature (`নমুনা স্বাক্ষর`)** modal verification before processing any cash withdrawal or maturity encashment voucher (`signatureVerified: true`).

### 2.4 Exact Cooperative Domain & Mathematical Rules
* **General Savings (`Code 07`):** Minimum opening balance is $20.00\text{ BDT}$. Bi-annual simple interest (posted June 30 and December 31) is calculated strictly on each month's **Minimum Closing Balance between the $5\text{th}$ day and the last calendar day ($T_m$) of the month**:
  $$M_m = \min_{d \in \{5, 6, \dots, T_m\}} B(d), \qquad I_{\text{half-year}} = \sum_{m} \left( M_m \times \frac{r_{\text{annual}}}{12} \right)$$
* **Child Education Savings (`Code 08` — CESS):** Strictly enforce child age at enrollment between $1\text{ day}$ and $12\text{ years}$ ($1\text{ day} \le \text{EnrollmentDate} - \text{ChildDOB} \le 12\text{ years}$) and require an uploaded Birth Registration Certificate or School Admission document.
* **Nominees (`নমিনী`):** Every member/account supports $1$ to $3$ nominees whose `sharePercentage` must sum to exactly $100.00\%$ ($\sum_{i=1}^{n} \text{sharePercentage}_i = 100\%$).
* **Guarantor Lien Locking (`জামানত লক`):** Disbursing a General Loan locks `lienLockedAmount` on each guarantor's `ShareAccount`/`SavingsAccount`. Enforce $\text{MaxWithdrawable} = \text{CurrentBalance} - \text{LienLockedAmount}$ on all withdrawals. Automatically release liens when loan principal reaches $0.00\text{ BDT}$.
* **Waterfall *Kisti* Allocation:** Allocate partial or lump-sum payments chronologically (`dueDate ASC`) in strict priority order: **Unpaid Fines (`05`, `06`, `09`) $\rightarrow$ Accrued Interest/Profit (`03`, `14`) $\rightarrow$ Principal (`02`, `13`)**.
* **Grace Period & Defaulter Engine:** The $1\text{st}$ through the $10\text{th}$ of each month is fine-free. On the $11\text{th}$ (shifted if the $10\text{th}$ is a Friday/Holiday in `HolidayCalendar`), assess late fees idempotently via `PenaltyAssessmentLog`. At $\ge 3$ consecutive missed monthly installments (`consecutiveMissedCount >= 3`), transition the account to `DEFAULTER` (`খেলাপি`), dispatch bilingual SMS/Email alerts, and enable printing of the official `তাগিদ পত্র`.

### 2.5 Two-Stage Field Collections & Server-Side Scope Isolation
* Any query executed by a `FIELD_OFFICER` must apply `buildMemberScopeWhere(user)` on the server so they can **only** view or collect from members assigned to their `assignedOfficerId` or `assignedAreaId`.
* Field Officer collections enter a staging `CollectionBatch` (`OPEN` $\rightarrow$ `SUBMITTED`) with a client-generated UUID `idempotencyKey` and only impact `CollectionReceipt`, `SubLedgerTransaction`, and `GlAccount` balances when verified and committed by a `MANAGER` or `SUPER_ADMIN`.

### 2.6 Access Credentials Vault Security
* Encrypt all secrets in `CredentialVault` at rest using **AES-256-GCM** (`src/lib/crypto.ts`) with a 32-byte master key (`VAULT_MASTER_KEY`), a unique 12-byte IV, and a 16-byte authentication tag.
* `GET /api/credentials` must **never** return decrypted secrets (always mask as `"••••••••••••"`).
* `POST /api/credentials/[id]/reveal` requires role authorization, step-up 6-digit Security PIN (or password) verification, and a synchronous transactional write to `AuditLog` (`action = "CREDENTIAL_REVEALED"`).

### 2.7 Bangladeshi Localization & Bilingual Switching (`[ EN | বাংলা ]`)
* **Default Language:** English (`en`). **Secondary Language:** Bengali (`bn`). Toggling `[ EN | বাংলা ]` must switch all labels, numerals, and "Taka in Words" (`টাকা কথায়`) instantaneously without losing form state.
* Normalize Bengali keyboard digits (`০`–`৯` $\rightarrow$ `0`–`9`) on every numeric input via `normalizeBengaliDigits()`.
* Format all BDT amounts in South Asian **Lakh / Crore** grouping (`৳ 12,50,000.00` / `৳ ১২,৫০,০০০.০০`) and all dates strictly as `DD-MM-YYYY` (`11-11-2026`).
* Validate Bangladesh mobile numbers with `^01[3-9]\d{8}$` and NIDs/Birth Certificates with `^(?:\d{10}|\d{13}|\d{17})$`.

---

## 3. Mandatory Execution & Verification Loop

For every atomic task in `docs/07-implementation-plan.md`:
1. Read the task and load its listed specification file(s) from `/docs`.
2. Implement the complete production code (zero placeholders, zero mock stubs, zero unvalidated inputs).
3. Run the verification suite before marking the task complete:
   ```bash
   npx prisma validate
   npx tsc --noEmit
   npx vitest run
   ```
4. Once all checks pass with zero errors, update the task checkbox from `[ ]` to `[x]` in `docs/implementation_plan.md` and proceed to the next sequential task.