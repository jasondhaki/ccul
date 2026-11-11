# 04 — Workflows, State Machines, Concurrency & API Specification

## Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)

> **Claude Code Context Directive:**
> Load this specification file whenever building or modifying Next.js Route Handlers (`src/app/api/**`), Server Actions, transaction services (`src/modules/**/service.ts`), waterfall *kisti* allocation logic, batch reconciliation flows, or scheduled cron jobs (`src/jobs/scheduler.ts`).

---

## 1. Loan (`Rin`) & Asset Lease (`Ijara`) Lifecycle State Machines

### 1.1 Valid State Transitions (`ContractLifecycleStatus`)

Both `LoanAccount` and `LeaseAccount` enforce a strict deterministic finite state machine. Any API call attempting an unlisted transition must be rejected with HTTP `409 Conflict`.

$$\text{DRAFT} \longrightarrow \text{PENDING\_APPROVAL} \longrightarrow \text{APPROVED} \longrightarrow \text{ACTIVE} \longrightarrow \text{SETTLED}$$

#### Exception & Delinquency Branches:
* **Rejection:** $\text{PENDING\_APPROVAL} \longrightarrow \text{REJECTED}$ (Terminal; releases any provisional lien holds).
* **Overdue Escalation:** $\text{ACTIVE} \longrightarrow \text{OVERDUE}$ (Triggered on the $11\text{th}$ of the month when $1$ or $2$ consecutive installments are unpaid).
* **Defaulter Escalation:** $\text{OVERDUE} \longrightarrow \text{DEFAULTER}$ (Triggered when `consecutiveMissedCount` $\ge 3$; dispatches bilingual SMS/Email and generates printable `তাগিদ পত্র`).
* **Cure / Recovery:** $\text{OVERDUE} \text{ or } \text{DEFAULTER} \longrightarrow \text{ACTIVE}$ (Triggered automatically when overdue installments are paid via Receipt Codes `02`/`03` or `13`/`14`).
* **Restructuring:** $\text{ACTIVE} \text{ or } \text{OVERDUE} \text{ or } \text{DEFAULTER} \longrightarrow \text{RESTRUCTURED} \longrightarrow \text{ACTIVE}$ (Requires `SUPER_ADMIN` or `MANAGER` approval; archives remaining schedule rows as `WAIVED` and generates a new schedule for the remaining principal).
* **Lease Repossession:** $\text{DEFAULTER} \longrightarrow \text{REPOSSESSED}$ (Applicable to `LeaseAccount` only; sets `ownershipStatus = REPOSSESSED`).

---

### 1.2 Atomic Transition Rules: `APPROVED` $\longrightarrow$ `ACTIVE` (Disbursement)

When a `MANAGER` or `SUPER_ADMIN` executes `POST /api/loans/[id]/disburse` (or `POST /api/leases/[id]/disburse`), the entire transition **must** execute inside a single serializable `prisma.$transaction()`:

1. **Eligibility & Lien Verification Guard:**
   * **General Loan (`GENERAL_LOAN`):** Verify borrower holds required Share ratio (e.g., $\ge 10\%$ of loan principal) and that total pledged collateral across all `LoanGuarantor` rows plus borrower's own pledged funds covers $100\%$ of `principalApproved`:
     $$\sum_{g=1}^{k} \left(\text{pledgedShareAmount}_g + \text{pledgedSavingsAmt}_g\right) + \text{blockedSavingsLinkAmt} \ge \text{principalApproved}$$
   * **MSS-Backed Loan (`MSS_BACKED_LOAN`):** Verify linked `TermDepositAccount.paidInstallmentsCount >= 36` ($3\text{ years}$) and `principalApproved <= principalDeposited * 0.80`.
   * **FDR-Backed Loan (`FDR_BACKED_LOAN`):** Verify linked `FdrAccount.status === 'ACTIVE'` and `principalApproved <= principalAmount * 0.90`.
2. **Lock Guarantor & Borrower Liens (`SELECT ... FOR UPDATE`):**
   * Increment `lienLockedAmount` on each guarantor's `ShareAccount` and/or `SavingsAccount` after verifying $\text{AvailableBalance} \ge \text{PledgedAmount}$.
   * For `FDR_BACKED_LOAN`, set `FdrAccount.lienLockedForLoan = true` and `FdrAccount.status = 'LIEN_LOCKED'`.
   * For `MSS_BACKED_LOAN`, increment `TermDepositAccount.lienLockedAmount`.
3. **Generate Installment Schedule Rows:**
   * Generate $N$ rows in `LoanRepaymentSchedule` (or `LeaseRentalSchedule`) using the exact `REDUCING_BALANCE` or `FLAT_RATE` algorithm from `docs/01-domain-and-financial-rules.md`.
   * Shift any `dueDate` falling on a Friday or a date in `HolidayCalendar` to the next working day.
   * Assert $\sum_{i=1}^{N} \text{principalDue}_i = \text{principalDisbursed}$.
4. **Create Outflow `PaymentVoucher` & Balanced `JournalEntry`:**
   * **Debit:** `1040 - Member Loans Receivable` (or `1045` for FDR Loan, `1050` for Lease) for `principalDisbursed`.
   * **Credit:** `1010 - Cash in Hand` (or `1020 - Cash at Bank`) for the net payout, plus any upfront deductions (`2050 - LPPF Reserve`, `4050 - Loan Form Fee`).
5. **Append `SubLedgerTransaction` & `AuditLog`:**
   * Insert immutable row in `SubLedgerTransaction` (`transactionType = 'LOAN_DISBURSEMENT'`, `balanceAfter = principalDisbursed`).

---

### 1.3 Atomic Transition Rules: `ACTIVE` $\longrightarrow$ `SETTLED` (Closure & Lien Release)

When a loan's `principalOutstanding`, `accruedInterest`, and `unpaidLoanFine` all reach $0.00\text{ BDT}$:
1. Transition `LoanAccount.lifecycleStatus = 'SETTLED'` and `status = 'CLOSED'`.
2. **Automatic Lien Release:**
   * Loop through all active `LoanGuarantor` rows where `isLienActive === true`.
   * Decrement `ShareAccount.lienLockedAmount` by `pledgedShareAmount` and `SavingsAccount.lienLockedAmount` by `pledgedSavingsAmt`.
   * Mark `LoanGuarantor.isLienActive = false` and set `releasedAt = now()`.
   * If `backedByFdrId` is present, set `FdrAccount.lienLockedForLoan = false` and restore `FdrAccount.status = 'ACTIVE'`.
   * If `backedByTermDepositId` is present, decrement `TermDepositAccount.lienLockedAmount`.
3. For a `LeaseAccount`, when `outstandingBalance == 0.00` and `buyoutResidualAmount` is paid, transition `ownershipStatus = 'TRANSFERRED_TO_MEMBER'`, set `transferCertIssuedAt = now()`, and unlock the printable **Ownership Transfer Certificate (`মালিকানা হস্তান্তর সনদ`)**.

---

## 2. Daily Collection Workflows: Counter Terminal vs. Two-Stage Field Batch

CMCCUL supports two collection channels that converge into the exact same immutable 15-code ledger engine:

### 2.1 Workflow A: Direct Counter Collection (`TELLER` / `ACCOUNTANT` / `MANAGER`)
Used at the Indira Road head office counter when a member pays directly and receives an immediate printed receipt (`রশিদ`):
1. Teller looks up member by `memberNumber` (`সদস্য নং`), enters amounts across Codes `01`–`15` (or clicks `[Quick Fill Due Amounts ⚡]`), and presses `Ctrl + Enter`.
2. `POST /api/receipts` executes inside a single `prisma.$transaction()`, immediately assigning the next `receiptNumber` and today's sequential `scrollNumber`, mutating sub-ledgers, posting the double-entry `JournalEntry`, and returning the printable receipt payload.

### 2.2 Workflow B: Two-Stage Field Officer Collection & Reconciliation (`FIELD_OFFICER` $\longrightarrow$ `MANAGER`)

#### Stage 1 — Field Collection (Mobile Staging):
1. `FIELD_OFFICER` collects cash or MFS in the parish/field and submits via `POST /api/collections/batch-items` with a client-generated `idempotencyKey`.
2. The server verifies that the target member belongs to the officer's `assignedOfficerId` or `assignedAreaId`.
3. If the officer does not have an `OPEN` `CollectionBatch` for today (`collectionDate`), one is created automatically.
4. A `CollectionBatchItem` is saved inside the batch with a `provisionalSlipNo`, incrementing `CollectionBatch.totalExpectedCash`.
5. **Crucial Isolation Rule:** Stage 1 does **not** increment the Samiti's main Cash Vault (`1010`), does **not** consume an official `receiptNumber`, and does **not** mutate member sub-account balances yet. The member receives a Provisional Field Collection Slip (`অস্থায়ী মাঠ আদায় স্লিপ`).
6. At the end of the field round, the officer clicks **Submit Batch to Manager** (`POST /api/collections/batches/[batchId]/submit`), transitioning the batch from `OPEN` $\longrightarrow$ `SUBMITTED`.

#### Stage 2 — End-of-Day Manager Reconciliation & Batch Commit:
1. In the evening, the `FIELD_OFFICER` hands over physical cash and MFS transaction references to the `MANAGER`.
2. The `MANAGER` opens the **Batch Reconciliation Desk**, counts the physical cash, enters `totalSubmittedCash`, and clicks **Approve & Post Batch** (`POST /api/collections/batches/[batchId]/verify`).
3. If `totalSubmittedCash !== totalExpectedCash`, the Manager can either flag the batch as `DISCREPANCY` with `discrepancyNotes` or post with an explicit shortage/excess adjustment.
4. **Atomic Batch Commit (`status = 'VERIFIED'`):** Inside a single `prisma.$transaction()`, the server iterates through every unposted `CollectionBatchItem` in the batch, invokes the core `postCollectionReceiptInsideTx()` engine for each item (generating official `CollectionReceipt`, `ReceiptLineItem`, `SubLedgerTransaction`, and `JournalEntry` rows linked via `reconciliationBatchId`), marks each item `isPostedToLedger = true`, and transitions the batch to `VERIFIED`.

---

## 3. Partial, Advance & Lumpy *Kisti* Waterfall Allocation Algorithm

Members frequently pay partial amounts (e.g., $1,500\text{ BDT}$ instead of a $2,240\text{ BDT}$ installment) or lump-sum advance amounts covering multiple months at once.

### 3.1 Priority Order Across Receipt Codes
When allocating a member's payment against a Loan, Lease, or Term Deposit (MSS/CESS), the system enforces this strict hierarchy:
$$\text{Priority 1: Unpaid Fines (Codes 05, 06, 09)} \longrightarrow \text{Priority 2: Accrued Interest / Profit (Codes 03, 14)} \longrightarrow \text{Priority 3: Principal (Codes 02, 13)}$$

### 3.2 Chronological Waterfall Allocation Across Schedule Rows
When an amount $A_{\text{paid}} > 0$ is applied to `LoanRepaymentSchedule`, `TermInstallmentSchedule`, or `LeaseRentalSchedule`:

1. Fetch all schedule rows for the target account where `status IN ('OVERDUE', 'PARTIAL', 'PENDING')`, ordered strictly by `dueDate ASC, installmentNo ASC` and locked via `FOR UPDATE`.
2. Initialize remaining unallocated amount $R = A_{\text{paid}}$.
3. Loop through each schedule row $s_i$ while $R > 0$:
   * Calculate remaining principal/installment needed on row $s_i$:
     $$D_i = s_i.\text{principalDue} - s_i.\text{principalPaid} \quad (\text{or } s_i.\text{amountDue} - s_i.\text{amountPaid} \text{ for MSS/CESS})$$
   * Let allocation $\Delta_i = \min(R, D_i)$.
   * Update row $s_i$:
     $$s_i.\text{principalPaid} \leftarrow s_i.\text{principalPaid} + \Delta_i, \qquad R \leftarrow R - \Delta_i$$
   * **Row Status Transition:**
     * If $s_i.\text{principalPaid} == s_i.\text{principalDue}$ (and interest on row $s_i$ is satisfied):
       * Set $s_i.\text{status} = \text{'PAID'}$, $s_i.\text{isPaid} = \text{true}$, $s_i.\text{paidDate} = \text{receiptDate}$.
       * Increment parent account's `paidInstallmentsCount` by $1$.
     * Else if $s_i.\text{principalPaid} > 0$:
       * Set $s_i.\text{status} = \text{'PARTIAL'}$.
4. **Delinquency Cure Check:**
   * Recalculate `consecutiveMissedCount` as the count of schedule rows with `dueDate < today` and `isPaid == false`.
   * If `consecutiveMissedCount == 0` and the parent account status was `DEFAULTER` or `OVERDUE`, automatically restore parent status to `ACTIVE`.

---

## 4. Concurrency Locking, Idempotency & Reversal Mechanics

### 4.1 Client-to-Database Idempotency Pipeline
Unstable mobile internet or double-clicking `Ctrl + Enter` on the counter numpad must never create duplicate receipts.
1. Every form mount (`New Collection Receipt`, `New Payment Voucher`, `Mobile Field Collection Modal`) generates a fresh UUID v4 `idempotencyKey` in React state.
2. Before executing any balance mutation, the transaction service checks for an existing record with `where: { idempotencyKey }`.
3. If found, the API immediately returns HTTP `200 OK` with the previously created receipt/voucher payload (`X-Idempotent-Replay: true`) without re-running the transaction.

### 4.2 Row-Level Locking (`SELECT ... FOR UPDATE`)
Inside every financial `prisma.$transaction()`, before reading `currentBalance`, `totalBalance`, `lienLockedAmount`, or `principalOutstanding`, acquire a pessimistic row lock on the target account row so concurrent requests serialize cleanly:

```typescript
// Helper in src/modules/ledger/locks.ts
export async function lockAccountForUpdate(
  tx: Prisma.TransactionClient,
  table: 'ShareAccount' | 'SavingsAccount' | 'TermDepositAccount' | 'FdrAccount' | 'LoanAccount' | 'LeaseAccount',
  accountId: string
) {
  await tx.$executeRawUnsafe(
    `SELECT id FROM "${table}" WHERE id = $1 FOR UPDATE`,
    accountId
  );
}
```

### 4.3 Mistake-Proof Receipt & Voucher Reversal (`POST /api/receipts/[id]/reverse`)
Accountants cannot delete or edit a posted receipt. When `SUPER_ADMIN` or `MANAGER` reverses a receipt (with mandatory `reversedReason` and 6-digit Security PIN verification):
1. Lock the `CollectionReceipt` row (`FOR UPDATE`) and verify `status === 'POSTED'` and `receiptDate > SystemSetting.closedThroughDate`.
2. For each `ReceiptLineItem` on the original receipt:
   * Lock the target sub-account (`FOR UPDATE`) and apply the exact inverse balance mutation (e.g., decrement `SavingsAccount.currentBalance` for Code `07`, or restore `LoanAccount.principalOutstanding` and reopen the corresponding `LoanRepaymentSchedule` rows for Code `02`).
   * Insert a new `SubLedgerTransaction` row with `transactionType = 'REVERSAL'`, swapping `debitAmount` and `creditAmount` from the original entry, and recording the updated `balanceAfter`.
3. Create a new reversing `JournalEntry` (`referenceType = 'REVERSAL'`, `referenceId = receipt.id`) where every `JournalLine` swaps the original `debit` and `credit` amounts on the corresponding `GlAccount` codes.
4. Update `CollectionReceipt`: set `status = 'REVERSED'`, `reversedReason`, `reversedById = user.id`, and `reversedAt = now()`.
5. Write an immutable `AuditLog` entry (`action = 'REVERSE_RECEIPT'`).

---

## 5. Complete API Route & Server Action Contract Catalog

### 5.1 Dashboard & Multi-Horizon Analytics API
* **Endpoint:** `GET /api/dashboard/analytics?range=daily|weekly|monthly|quarterly|yearly&date=YYYY-MM-DD`
* **Allowed Roles:** `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT`, `TELLER`, `AUDITOR`
* **Response Payload (`200 OK`):**
  ```json
  {
    "kpiCards": {
      "todayCollectionBdt": "48500.00",
      "todayReceiptCount": 19,
      "weeklyCollectionBdt": "284500.00",
      "weeklyGrowthPercent": "8.40",
      "monthlyCollectionBdt": "1245000.00",
      "monthlyGrowthPercent": "12.15",
      "quarterlyCollectionBdt": "3680000.00",
      "yearlyCollectionBdt": "14520000.00",
      "activeMembersCount": 642,
      "totalSavingsLiabilityBdt": "28450000.00",
      "totalLoanPortfolioBdt": "19600000.00",
      "activeDefaultersCount": 14,
      "cashInHandBdt": "165400.00",
      "cashAtBankAndMfsBdt": "4820000.00"
    },
    "timeSeries": [
      {
        "labelEn": "Nov 11",
        "labelBn": "১১ নভে",
        "collectionsBdt": "48500.00",
        "disbursementsAndWithdrawalsBdt": "15000.00",
        "netCashflowBdt": "33500.00"
      }
    ],
    "receiptCodeBreakdown": [
      { "rowCode": "01", "labelEn": "Share Deposit", "labelBn": "শেয়ার জমা", "amountBdt": "125000.00", "percentage": "10.04" },
      { "rowCode": "02", "labelEn": "Loan Repayment", "labelBn": "ঋণ ফেরত", "amountBdt": "480000.00", "percentage": "38.55" }
    ],
    "recentReceipts": [],
    "urgentAlerts": {
      "defaulters": [],
      "maturingAccountsThisMonth": []
    }
  }
  ```

---

### 5.2 Fast Member Lookup & Receipt Pre-Fill API
* **Endpoint:** `GET /api/members/lookup?q={memberNumberOrPhoneOrName}`
* **Latency Target:** $< 50\text{ ms}$ (Uses indexed lookup on `memberNumber` and `mobileNumber`, scoped via `buildMemberScopeWhere(user)`).
* **Response Payload (`200 OK`):**
  Returns member profile, photo/signature URLs, active balances, and a pre-computed `suggestedReceiptRows` map for Codes `01`–`15` so the `[Quick Fill Due Amounts ⚡]` (`F9`) button populates all due installments and unpaid fines in $1$ click:
  ```json
  {
    "member": {
      "id": "clx_mem_1042",
      "memberNumber": "1042",
      "passbookNumber": "PB-1042",
      "fullNameEn": "Rosaline Gomes",
      "fullNameBn": "রোজালিন গোমেজ",
      "churchName": "Tejgaon Catholic Church",
      "mobileNumber": "01711223344",
      "photoUrl": "/uploads/members/1042-photo.jpg",
      "signatureUrl": "/uploads/members/1042-sig.png",
      "status": "ACTIVE"
    },
    "accountsByRowCode": {
      "01": [{ "id": "sh_1", "accountNumber": "SH-1042", "balance": "5000.00", "suggestedDue": "100.00" }],
      "02": [{ "id": "ln_1", "accountNumber": "LN-1042-01", "principalOutstanding": "24000.00", "suggestedDue": "2000.00" }],
      "03": [{ "id": "ln_1", "accountNumber": "LN-1042-01", "accruedInterest": "240.00", "suggestedDue": "240.00" }],
      "04": [{ "id": "ln_1", "accountNumber": "LN-1042-01", "lppfPaid": "200.00", "suggestedDue": "0.00" }],
      "05": [{ "id": "sh_1", "accountNumber": "SH-1042", "unpaidFine": "0.00", "suggestedDue": "0.00" }],
      "06": [{ "id": "ln_1", "accountNumber": "LN-1042-01", "unpaidFine": "0.00", "suggestedDue": "0.00" }],
      "07": [{ "id": "gs_1", "accountNumber": "GS-1042", "balance": "18450.00", "suggestedDue": "500.00" }],
      "08": [
        { "id": "mss_1", "accountNumber": "MSS-1042-A", "schemeType": "MONTHLY_SAVINGS_SCHEME", "balance": "15000.00", "suggestedDue": "500.00" }
      ],
      "09": [{ "id": "mss_1", "accountNumber": "MSS-1042-A", "unpaidFine": "0.00", "suggestedDue": "0.00" }],
      "11": [{ "id": "fdr_1", "accountNumber": "FDR-1042-01", "principalAmount": "100000.00", "suggestedDue": "0.00" }],
      "13": [],
      "14": []
    }
  }
  ```

---

### 5.3 Atomic 15-Code Daily Collection Receipt API
* **Endpoint:** `POST /api/receipts`
* **Allowed Roles:** `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT`, `TELLER`
* **Request Schema (Zod):**
  ```typescript
  export const CreateReceiptSchema = z.object({
    idempotencyKey: z.string().uuid(),
    memberId: z.string().min(1),
    receiptDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    manualReceiptNumber: z.string().optional(), // Optional backlog override
    paymentMode: z.enum(['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MFS_BKASH', 'MFS_NAGAD', 'MFS_ROCKET']),
    bankOrMfsReference: z.string().optional(),
    remarks: z.string().optional(),
    lineItems: z.array(
      z.object({
        rowCode: z.enum(['01','02','03','04','05','06','07','08','09','10','11','12','13','14','15']),
        subTypeKey: z.string().min(1),
        accountNumber: z.string().optional(),
        targetSubAccountId: z.string().optional(),
        customNote: z.string().optional(),
        amount: z.string().regex(/^\d+(\.\d{1,2})?$/), // Positive Decimal string
      })
    ).min(1),
    expectedTotalAmount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  });
  ```
* **Transactional Pipeline (`prisma.$transaction`):**
  1. Check `idempotencyKey`. Check `receiptDate > SystemSetting.closedThroughDate`.
  2. Sum all `lineItems.amount` using `Decimal.js` and assert exact equality with `expectedTotalAmount` ($> 0.00$).
  3. Increment `SystemSetting.nextReceiptNumber` (or validate `manualReceiptNumber` uniqueness) and compute today's sequential `scrollNumber = MAX(scrollNumber WHERE receiptDate = today) + 1`.
  4. Generate `amountInWordsEn` and `amountInWordsBn` via `src/lib/number-to-words.ts`.
  5. Insert `CollectionReceipt` and `ReceiptLineItem` rows.
  6. Execute sub-ledger updates for each row (`01`–`15`), updating `SavingsDailyBalance` for Code `07`, running waterfall schedule allocation for Codes `02`, `03`, `08`, `13`, `14`, and releasing guarantor liens if a loan reaches `0.00` principal.
  7. Create balanced `JournalEntry` (Debit `1010` for `CASH`, `1020` for `BANK_TRANSFER`/`CHEQUE`, or `1030` for `MFS_*`; Credit each line item's mapped `glAccountCode`).
  8. Write `AuditLog` and trigger optional SMS receipt confirmation hook.

---

### 5.4 Payment Vouchers & Withdrawals API
* **Endpoint:** `POST /api/vouchers`
* **Allowed Roles:** `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT`
* **Supported `voucherType` Workflows:**
  1. **`SAVINGS_WITHDRAWAL`:**
     * Requires `signatureVerified: true`.
     * Locks `SavingsAccount` (`FOR UPDATE`) and enforces:
       $$\text{WithdrawalAmount} \le \text{currentBalance} - \text{lienLockedAmount} - 20.00\text{ BDT (Min Balance)}$$
     * Decrements `currentBalance`, updates today's `SavingsDailyBalance` snapshot (which immediately lowers the 5th-to-30th qualifying minimum balance $M_m$ if withdrawn on or after the 5th!), and posts `JournalEntry` (Debit `2020`, Credit `1010`/`1020`).
  2. **`TERM_MATURITY_PAYOUT` & `FDR_ENCASHMENT`:**
     * Verifies `lienLockedAmount == 0` and `lienLockedForLoan == false`.
     * Computes matured or premature payout per `docs/01-domain-and-financial-rules.md`, marks account `CLOSED`, and posts compound `JournalEntry` (Debiting Liability `2030`/`2040` for principal and Expense `5020`/`5030` for unaccrued interest; Crediting Cash/Bank `1010`/`1020`).
  3. **`LPPF_CLAIM_SETTLEMENT`:**
     * Settles a deceased/disabled borrower's remaining loan balance against `2050 - LPPF Reserve Fund` without cash outflow (Debit `2050`, Credit `1040`), closes the loan, and releases all guarantor liens.
  4. **`OFFICE_EXPENSE` & `BANK_CONTRA`:**
     * Posts direct double-entry voucher between selected Expense GL (`5040`–`5090`) or Bank GL (`1020`) and Cash (`1010`).

---

### 5.5 Module CRUD & Accounting Endpoints Summary

| Method & Endpoint | Allowed Roles | Description |
| :--- | :--- | :--- |
| `POST /api/members` | `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT` | Enrolls member, validates $1$–$3$ nominees ($\sum = 100\%$), and auto-creates default `ShareAccount` (`SH-XXXX`) & `SavingsAccount` (`GS-XXXX`). |
| `PATCH /api/members/[id]` | `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT` | Updates member KYC, church (`মণ্ডলী`), photo/signature, or nominees with `AuditLog` diff. |
| `GET /api/members/[id]/passbook` | All Roles (Scoped) | Returns unified chronological `SubLedgerTransaction` passbook across Share, Savings, MSS/CESS, FDR, and Loan accounts. |
| `POST /api/savings/term-deposits` | `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT` | Opens MSS (5/10 yr) or CESS (14/21 yr; validates child age $1\text{ day}$–$12\text{ yrs}$ + birth/school doc URL) and pre-generates all $60/120/168/252$ `TermInstallmentSchedule` rows. |
| `POST /api/savings/fdr` | `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT` | Opens `FdrAccount` and generates printable FDR Certificate metadata. |
| `POST /api/savings/biannual-interest` | `SUPER_ADMIN`, `MANAGER` | `mode = 'PREVIEW' \| 'POST'`. Calculates $\min_{d \in [5, T_m]} B(d)$ across the 6-month window and credits all qualifying `SavingsAccount` rows + GL `5010` / `2020`. |
| `POST /api/loans/apply` | `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT` | Creates `LoanAccount` (`PENDING_APPROVAL`) with `LoanGuarantor` pledges and validates Share/Savings eligibility. |
| `POST /api/loans/[id]/approve` | `SUPER_ADMIN`, `MANAGER` | Transitions `PENDING_APPROVAL` $\longrightarrow$ `APPROVED`. |
| `POST /api/loans/[id]/disburse` | `SUPER_ADMIN`, `MANAGER` | Locks guarantor liens, generates `LoanRepaymentSchedule`, creates `PaymentVoucher`, and transitions to `ACTIVE`. |
| `POST /api/leases/apply` & `/disburse` | `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT` | Creates and disburses Asset Lease (`Ijara`), recording `downPayment`, `rentalSchedule`, and `SAMITI_OWNED` status. |
| `GET /api/reports/daily-scroll` | Counter & Admin Roles | Returns the `Receipt x Code (01-15)` matrix for a selected date (`দৈনিক স্ক্রল বহি`). |
| `GET /api/reports/financials` | `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT`, `AUDITOR` | Generates `cash-book`, `bank-ledger`, `receipt-payment`, `income-expenditure`, `trial-balance`, and `balance-sheet` for any date range. |
| `POST /api/accounting/year-end-close` | `SUPER_ADMIN` (PIN) | Allocates Net Surplus ($15\%$ to `3010` Statutory Reserve, $3\%$ to `2080` Co-op Dev Fund, remainder to `3020` Retained Earnings) and sets `closedThroughDate`. |

---

## 6. Automated Background Cron Jobs (`src/jobs/scheduler.ts`)

All background jobs must be idempotent, log execution metrics, and support manual trigger buttons in the Admin Settings UI (in case the server was powered off overnight):

1. **Job 1 — Daily End-of-Day Savings Balance Snapshot (`55 23 * * *` / `11:55 PM` Daily):**
   * Queries all active `SavingsAccount` records and upserts `(savingsAccountId, todayDate, currentBalance)` into `SavingsDailyBalance`.
   * Backfill self-healing: On server startup, checks if any past calendar days in the current month are missing snapshots and backfills them from `SubLedgerTransaction` history.
2. **Job 2 — Monthly Late Fee / Penalty Assessment Engine (`5 0 11 * *` / `12:05 AM` on the 11th):**
   * Checks if the $10\text{th}$ of the current month was a Friday or present in `HolidayCalendar`. If so, defers execution until `00:05 AM` the day after the extended grace date.
   * Scans `LoanRepaymentSchedule` and `TermInstallmentSchedule` rows for `(currentYear, currentMonth)` where `isPaid == false` and `dueDate <= graceDate`.
   * Checks `PenaltyAssessmentLog` unique key `(accountId, billingYear, billingMonth, rowCode)`. If not yet assessed:
     * Assesses Code `06` fine on overdue `LoanAccount` rows, Code `09` fine on overdue `TermDepositAccount` rows, and Code `05` fine on `ShareAccount` rows missing mandatory monthly share deposits.
     * Increments `consecutiveMissedCount` by $1$ on the parent account.
3. **Job 3 — Automated Defaulter Detection & Bilingual SMS/Email Dispatcher (`0 9 11 * *` / `09:00 AM` on the 11th):**
   * Queries all `LoanAccount` and `TermDepositAccount` rows where `consecutiveMissedCount >= SystemSetting.defaulterMonthsThreshold` (default $3$).
   * Transitions `status = 'DEFAULTER'` (`খেলাপি`).
   * Dispatches bilingual SMS and Email to the member (`triggerReason = 'DEFAULTER_3_MONTHS'`) and logs the provider response in `NotificationLog`.
   * If `consecutiveMissedCount >= 4` on a `LoanAccount`, also dispatches SMS alerts to all linked `LoanGuarantor` phone numbers (`triggerReason = 'GUARANTOR_4_MONTHS'`).
4. **Job 4 — Bi-Annual General Savings Interest Batch Generator (`0 18 30 6 *` & `0 18 31 12 *`):**
   * Runs on June 30 (`JAN_JUN`) and December 31 (`JUL_DEC`) at `06:00 PM`, generating the previewable interest calculation batch based on the 5th-to-last-day minimum balance rule for one-click Manager approval.