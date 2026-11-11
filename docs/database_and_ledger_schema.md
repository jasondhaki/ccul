# 02 — Database & Immutable Ledger Schema Specification
## Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)

> **Claude Code Context Directive:**
> Load this file whenever creating or modifying `prisma/schema.prisma`, database migrations, `prisma/seed.ts`, repository queries, or double-entry accounting services. Every table, column type, constraint, and index defined below must be implemented without omission.

---

## 1. Core Database & Accounting Architecture Laws

### 1.1 The Five Golden Rules of the CMCCUL Database
1. **Zero Floating-Point Storage:** Every monetary column in PostgreSQL MUST use `@db.Decimal(15, 2)`. Every interest rate or percentage column MUST use `@db.Decimal(5, 2)`.
2. **Append-Only Financial Immutability:** Historical rows in `JournalEntry`, `JournalLine`, `SubLedgerTransaction`, `CollectionReceipt`, and `PaymentVoucher` must **never** be deleted (`DELETE`) or silently mutated. If an accountant makes an error on a posted receipt or voucher, it must be corrected via an explicit **Reversal / Void Transaction** that:
   * Marks the original receipt/voucher status as `REVERSED` (recording `reversedReason`, `reversedById`, and `reversedAt`).
   * Inserts a new offsetting `JournalEntry` (`referenceType = "REVERSAL"`) and `SubLedgerTransaction` (`transactionType = "REVERSAL"`) that restores the exact prior account balances.
3. **Strict ACID Transaction Boundaries:** Every financial operation (Daily Receipt posting, Voucher disbursement, Batch reconciliation, Bi-Annual interest posting, or Loan disbursement) must execute inside a single `prisma.$transaction(async (tx) => { ... }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })` (or explicit `SELECT ... FOR UPDATE` row locking on the parent account).
4. **Derived vs. Cached Balance Synchronization:** Every sub-account (`ShareAccount`, `SavingsAccount`, `TermDepositAccount`, `FdrAccount`, `LoanAccount`, `LeaseAccount`) and `GlAccount` maintains a cached balance column (`currentBalance`, `totalBalance`, or `principalOutstanding`) for fast read performance. However, this column may **only** be updated inside the same atomic database transaction that appends the corresponding `SubLedgerTransaction` and `JournalLine` rows.
5. **Idempotency Enforcement:** Every mutating financial table (`CollectionReceipt`, `PaymentVoucher`, `CollectionBatchItem`, `PenaltyAssessmentLog`, `SavingsInterestPosting`) enforces a unique `idempotencyKey` or composite unique constraint so network retries never double-credit or double-charge a member.

---

## 2. Complete Production Prisma Schema (`prisma/schema.prisma`)

```prisma
// prisma/schema.prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ============================================================================
// 1. AUTHENTICATION, RBAC, PARISH/AREA ISOLATION & SYSTEM SETTINGS
// ============================================================================

enum Role {
  SUPER_ADMIN   // President / General Secretary: Full access, Vault reveal, Reversals, Approvals
  MANAGER       // Office Manager: Approvals, Batch Reconciliation, Interest & Year-End runs
  ACCOUNTANT    // Senior Accountant: Receipts, Payment Vouchers, Member Onboarding, Reports
  TELLER        // Counter Teller: 15-Code Daily Collection Receipts, Member Lookup, Daily Scroll
  FIELD_OFFICER // Math Kormi: Scoped strictly to assigned Area/Parish & Pending Collection Batches
  AUDITOR       // Read-Only Committee Member / External Auditor: Zero mutation permissions
}

enum StaffStatus {
  ACTIVE
  SUSPENDED
  TERMINATED
}

enum Language {
  en
  bn
}

model User {
  id                String      @id @default(cuid())
  username          String      @unique
  email             String?     @unique
  passwordHash      String      // bcrypt (cost factor >= 12)
  pinHash           String?     // 6-digit PIN hash for Credential Vault reveal & high-value overrides
  fullNameEn        String
  fullNameBn        String?
  phone             String?
  role              Role        @default(ACCOUNTANT)
  status            StaffStatus @default(ACTIVE)
  tokenVersion      Int         @default(1) // Incremented on SUSPEND/TERMINATE to instantly revoke JWTs
  preferredLanguage Language    @default(en)
  signatureUrl      String?
  assignedAreaId    String?
  assignedArea      AreaCenter? @relation("AssignedFieldOfficers", fields: [assignedAreaId], references: [id])
  lastLoginAt       DateTime?
  createdAt         DateTime    @default(now())
  updatedAt         DateTime    @updatedAt

  assignedMembers     Member[]            @relation("MemberFieldOfficer")
  collectedReceipts   CollectionReceipt[] @relation("ReceiptCollector")
  reversedReceipts    CollectionReceipt[] @relation("ReceiptReverser")
  paymentVouchers     PaymentVoucher[]    @relation("VoucherPreparer")
  approvedVouchers    PaymentVoucher[]    @relation("VoucherApprover")
  collectionBatches   CollectionBatch[]   @relation("BatchOfficer")
  verifiedBatches     CollectionBatch[]   @relation("BatchVerifier")
  subLedgerEntries    SubLedgerTransaction[] @relation("SubLedgerActor")
  journalEntries      JournalEntry[]      @relation("JournalCreator")
  updatedCredentials  CredentialVault[]   @relation("CredentialUpdater")
  auditLogs           AuditLog[]

  @@index([role, status])
  @@index([assignedAreaId])
}

model AreaCenter {
  id          String   @id @default(cuid())
  areaCode    String   @unique // e.g., "AREA-01", "TEJGAON", "RAJABAZAR"
  nameEn      String   // e.g., "West Rajabazar & Indira Road Zone"
  nameBn      String   // e.g., "পশ্চিম রাজাবাজার ও ইন্দিরা রোড জোন"
  churchName  String   // Associated Parish / Church (মণ্ডলী)
  meetingDay  String?  // Optional weekly collection day (e.g., "MONDAY")
  isActive    Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  officers    User[]   @relation("AssignedFieldOfficers")
  members     Member[]
}

model SystemSetting {
  id                           String   @id @default("default")
  orgNameEn                    String   @default("Christian Mitobayee Co-operative Credit Union Ltd.")
  orgNameBn                    String   @default("খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ")
  addressEn                    String   @default("70-D/1, Indira Road (West Rajabazar), Sher-e-Bangla Nagar, Dhaka-1207")
  addressBn                    String   @default("৭০-ডি/১, ইন্দিরা রোড (পশ্চিম রাজাবাজার), শেরে-বাংলা নগর, ঢাকা-১২০৭")
  phone                        String   @default("01731402777")
  email                        String   @default("mitobayee@yahoo.com")
  establishedYear              String   @default("1991")
  regNo                        String   @default("164/2001")
  amendedRegNo                 String   @default("69/2010")
  generalSavingsMinDeposit     Decimal  @default(20.00) @db.Decimal(15, 2)
  generalSavingsAnnualRate     Decimal  @default(6.00) @db.Decimal(5, 2)  // 6.00% per annum
  shareUnitValue               Decimal  @default(100.00) @db.Decimal(15, 2) // 100 BDT per share
  mandatoryMonthlyShareAmt     Decimal  @default(100.00) @db.Decimal(15, 2)
  defaultShareFineAmt          Decimal  @default(10.00) @db.Decimal(15, 2)  // Code 05 default fine
  defaultLoanFineRate          Decimal  @default(2.00) @db.Decimal(5, 2)   // Code 06 default % on overdue
  defaultSavingsFinePerHundred Decimal  @default(2.00) @db.Decimal(5, 2)   // Code 09: 2 BDT per 100 BDT
  gracePeriodEndDay            Int      @default(10) // 1st to 10th of month is fine-free
  defaulterMonthsThreshold     Int      @default(3)  // 3 consecutive missed months = DEFAULTER
  statutoryReservePercent      Decimal  @default(15.00) @db.Decimal(5, 2)  // BD Co-op Act: min 15% of Net Surplus
  coopDevFundPercent           Decimal  @default(3.00) @db.Decimal(5, 2)   // BD Co-op Act: 3% Co-op Dev Fund
  nextReceiptNumber            Int      @default(20268)
  nextVoucherNumber            Int      @default(10001)
  currentFiscalYear            Int      @default(2026)
  closedThroughDate            DateTime? @db.Date // Blocks backdated entries on or before this date
  smsNotificationsEnabled      Boolean  @default(true)
  emailNotificationsEnabled    Boolean  @default(true)
  updatedAt                    DateTime @updatedAt
}

model HolidayCalendar {
  id          String   @id @default(cuid())
  holidayDate DateTime @unique @db.Date
  titleEn     String
  titleBn     String
  isFriday    Boolean  @default(false)
  createdAt   DateTime @default(now())
}

// ============================================================================
// 2. MEMBER (SODOSSHO) KYC, NOMINEES & SHARE CAPITAL
// ============================================================================

enum MemberStatus {
  ACTIVE
  INACTIVE
  SUSPENDED
  BLACKLISTED
  CLOSED
  DECEASED
}

enum Gender {
  MALE
  FEMALE
  OTHER
}

model Member {
  id                  String       @id @default(cuid())
  memberNumber        String       @unique // সদস্য নং (e.g., "1042" or "CMCCUL-1042")
  passbookNumber      String?      @unique // পাশবই নং
  fullNameEn          String
  fullNameBn          String
  fatherOrHusbandName String
  motherName          String
  dateOfBirth         DateTime     @db.Date
  gender              Gender       @default(MALE)
  nationality         String       @default("Bangladeshi")
  birthPlace          String?
  religion            String       @default("Christianity")
  churchName          String       // মণ্ডলী (Parish / Church)
  areaId              String?
  area                AreaCenter?  @relation(fields: [areaId], references: [id])
  assignedOfficerId   String?
  assignedOfficer     User?        @relation("MemberFieldOfficer", fields: [assignedOfficerId], references: [id])
  profession          String?
  workplaceAddress    String?
  presentAddress      String
  permanentAddress    String
  mobileNumber        String       // Validated ^01[3-9]\d{8}$
  secondaryPhone      String?
  email               String?
  nidOrBirthCertNo    String?      // Validated 10, 13, or 17 digits
  bloodGroup          String?
  photoUrl            String?      // Passport aspect ratio 3.5cm x 4.5cm
  signatureUrl        String?      // নমুনা স্বাক্ষর displayed during withdrawals
  admissionDate       DateTime     @default(now()) @db.Date
  closedDate          DateTime?    @db.Date
  status              MemberStatus @default(ACTIVE)
  notes               String?
  createdAt           DateTime     @default(now())
  updatedAt           DateTime     @updatedAt

  nominees            Nominee[]
  shareAccount        ShareAccount?
  savingsAccounts     SavingsAccount[]
  termDeposits        TermDepositAccount[]
  fdrAccounts         FdrAccount[]
  loans               LoanAccount[]
  leases              LeaseAccount[]
  guaranteesGiven     LoanGuarantor[]        @relation("GuarantorMember")
  receipts            CollectionReceipt[]
  paymentVouchers     PaymentVoucher[]
  batchItems          CollectionBatchItem[]
  subLedgerEntries    SubLedgerTransaction[]
  notifications       NotificationLog[]

  @@index([memberNumber])
  @@index([mobileNumber])
  @@index([fullNameEn])
  @@index([fullNameBn])
  @@index([assignedOfficerId, status])
  @@index([areaId, status])
}

model Nominee {
  id              String   @id @default(cuid())
  memberId        String
  member          Member   @relation(fields: [memberId], references: [id], onDelete: Cascade)
  targetAccountNo String?  // Null = default member-level nominee; non-null = overrides specific account
  fullName        String
  relationship    String
  address         String
  phone           String?
  nidOrBirthCert  String?
  photoUrl        String?
  sharePercentage Decimal  @db.Decimal(5, 2) // Sum across nominees for a member/account MUST equal 100.00
  createdAt       DateTime @default(now())

  @@index([memberId])
}

// Receipt Code 01 (Share Deposit) & Code 05 (Share Fine)
model ShareAccount {
  id               String        @id @default(cuid())
  memberId         String        @unique
  member           Member        @relation(fields: [memberId], references: [id], onDelete: Cascade)
  accountNumber    String        @unique // হিসাব নং (e.g., "SH-1042")
  totalShares      Int           @default(0)
  totalBalance     Decimal       @default(0.00) @db.Decimal(15, 2)
  lienLockedAmount Decimal       @default(0.00) @db.Decimal(15, 2) // Pledged for own or guaranteed loans
  unpaidShareFine  Decimal       @default(0.00) @db.Decimal(15, 2) // Code 05 unpaid fine balance
  lastDepositDate  DateTime?     @db.Date
  status           AccountStatus @default(ACTIVE)
  createdAt        DateTime      @default(now())
  updatedAt        DateTime      @updatedAt
}

// ============================================================================
// 3. SAVINGS, MSS, CHILD EDUCATION (CESS) & FDR CONTRACT TABLES
// ============================================================================

enum AccountStatus {
  ACTIVE
  DORMANT
  DEFAULTER
  MATURED
  LIEN_LOCKED
  CLOSED
}

// 3A. General Savings Account (সাধারণ সঞ্চয়ী হিসাব - Receipt Code 07)
model SavingsAccount {
  id                String        @id @default(cuid())
  memberId          String
  member            Member        @relation(fields: [memberId], references: [id])
  accountNumber     String        @unique // হিসাব নং (e.g., "GS-1042")
  currentBalance    Decimal       @default(0.00) @db.Decimal(15, 2)
  lienLockedAmount  Decimal       @default(0.00) @db.Decimal(15, 2) // Locked for loan/guarantor security
  unpaidDepositFine Decimal       @default(0.00) @db.Decimal(15, 2) // Code 09
  interestRate      Decimal       @default(6.00) @db.Decimal(5, 2)
  status            AccountStatus @default(ACTIVE)
  openedDate        DateTime      @default(now()) @db.Date
  closedDate        DateTime?     @db.Date
  createdAt         DateTime      @default(now())
  updatedAt         DateTime      @updatedAt

  dailyBalanceSnapshots SavingsDailyBalance[]
  interestPostings      SavingsInterestPosting[]

  @@index([memberId, status])
}

// Daily closing balance snapshot to compute 5th-to-End-of-Month Minimum Balance
model SavingsDailyBalance {
  id               String         @id @default(cuid())
  savingsAccountId String
  savingsAccount   SavingsAccount @relation(fields: [savingsAccountId], references: [id], onDelete: Cascade)
  balanceDate      DateTime       @db.Date
  closingBalance   Decimal        @db.Decimal(15, 2)

  @@unique([savingsAccountId, balanceDate])
  @@index([balanceDate])
}

model SavingsInterestPosting {
  id               String         @id @default(cuid())
  savingsAccountId String
  savingsAccount   SavingsAccount @relation(fields: [savingsAccountId], references: [id])
  fiscalYear       Int
  halfYearPeriod   String         // "JAN_JUN" (Posted June 30) or "JUL_DEC" (Posted Dec 31)
  qualifyingMonths Json           // Stores { "1": "5000.00", "2": "5200.00", ... } min balances
  annualRateUsed   Decimal        @db.Decimal(5, 2)
  interestAmount   Decimal        @db.Decimal(15, 2)
  postedAt         DateTime       @default(now())
  postedById       String
  journalEntryId   String?

  @@unique([savingsAccountId, fiscalYear, halfYearPeriod])
}

// 3B. Monthly Savings Scheme (MSS) & Child Education Savings Scheme (CESS) (Receipt Code 08)
enum TermSchemeType {
  MONTHLY_SAVINGS_SCHEME  // মাসিক সঞ্চয় প্রকল্প (5 or 10 Years)
  CHILD_EDUCATION_SAVINGS // শিশু শিক্ষা সঞ্চয়ী প্রকল্প (14 or 21 Years)
}

enum MaturityCalcMode {
  EXACT_COMPOUND_FORMULA
  BYLAW_SLAB_LOOKUP
}

model SchemeProductConfig {
  id                    String           @id @default(cuid())
  productCode           String           @unique // e.g., "MSS-5Y-500", "CESS-14Y-500"
  nameEn                String
  nameBn                String
  schemeType            TermSchemeType
  calculationMode       MaturityCalcMode @default(BYLAW_SLAB_LOOKUP)
  tenureYears           Int              // 5, 10 (MSS) or 14, 21 (CESS)
  totalInstallments     Int              // 60, 120, 168, 252
  monthlyInstallment    Decimal          @db.Decimal(15, 2) // 200, 500, 1000, 2000, 5000
  annualInterestRate    Decimal          @db.Decimal(5, 2)
  maturityBonusAmount   Decimal          @default(0.00) @db.Decimal(15, 2)
  guaranteedMaturityAmt Decimal          @db.Decimal(15, 2)
  lateFeePerHundred     Decimal          @default(2.00) @db.Decimal(5, 2)
  loanEligibleAfterMos  Int              @default(36) // Eligible for MSS-backed loan after 36 paid installments
  maxLoanPercentage     Decimal          @default(80.00) @db.Decimal(5, 2)
  isActive              Boolean          @default(true)
  createdAt             DateTime         @default(now())
}

model TermDepositAccount {
  id                      String         @id @default(cuid())
  memberId                String
  member                  Member         @relation(fields: [memberId], references: [id])
  accountNumber           String         @unique // হিসাব নং (e.g., "MSS-1042-A" or "CESS-1042-A")
  productConfigId         String?
  schemeType              TermSchemeType
  tenureYears             Int            // 5, 10, 14, 21
  monthlyInstallment      Decimal        @db.Decimal(15, 2)
  totalInstallments       Int            // 60, 120, 168, 252
  paidInstallmentsCount   Int            @default(0)
  consecutiveMissedCount  Int            @default(0) // >= 3 triggers DEFAULTER status & SMS/Email
  principalDeposited      Decimal        @default(0.00) @db.Decimal(15, 2)
  accruedInterest         Decimal        @default(0.00) @db.Decimal(15, 2)
  bonusAmount             Decimal        @default(0.00) @db.Decimal(15, 2)
  expectedMaturityAmount  Decimal        @db.Decimal(15, 2)
  unpaidLateFine          Decimal        @default(0.00) @db.Decimal(15, 2) // Code 09
  lienLockedAmount        Decimal        @default(0.00) @db.Decimal(15, 2)

  // Child Education Specific Fields (Mandatory when schemeType == CHILD_EDUCATION_SAVINGS)
  childFullName           String?
  childDateOfBirth        DateTime?      @db.Date
  childAgeDaysAtEnroll    Int?           // Validated: >= 1 day and <= 12 years
  birthCertOrSchoolDocUrl String?        // জন্মনিবন্ধন বা স্কুলের ভর্তির প্রমাণপত্র

  startDate               DateTime       @db.Date
  maturityDate            DateTime       @db.Date
  closedDate              DateTime?      @db.Date
  status                  AccountStatus  @default(ACTIVE)
  createdAt               DateTime       @default(now())
  updatedAt               DateTime       @updatedAt

  installmentSchedule     TermInstallmentSchedule[]
  backedLoans             LoanAccount[]  @relation("BackedByTermDeposit")

  @@index([memberId, status])
  @@index([consecutiveMissedCount, status])
}

model TermInstallmentSchedule {
  id                   String             @id @default(cuid())
  termDepositAccountId String
  termDepositAccount   TermDepositAccount @relation(fields: [termDepositAccountId], references: [id], onDelete: Cascade)
  installmentNo        Int                // 1 to N
  billingYear          Int
  billingMonth         Int                // 1 to 12
  dueDate              DateTime           @db.Date // 10th of the billing month
  amountDue            Decimal            @db.Decimal(15, 2)
  amountPaid           Decimal            @default(0.00) @db.Decimal(15, 2)
  fineAssessed         Decimal            @default(0.00) @db.Decimal(15, 2)
  finePaid             Decimal            @default(0.00) @db.Decimal(15, 2)
  status               ScheduleRowStatus  @default(PENDING)
  isPaid               Boolean            @default(false)
  paidDate             DateTime?          @db.Date

  @@unique([termDepositAccountId, installmentNo])
  @@index([dueDate, isPaid])
  @@index([billingYear, billingMonth, isPaid])
}

// 3C. Fixed Deposit Receipt (FDR - স্থায়ী আমানত - Receipt Codes 11, 13, 14)
enum FdrPayoutMode {
  AT_MATURITY
  MONTHLY
  QUARTERLY
  YEARLY
}

model FdrAccount {
  id                String        @id @default(cuid())
  memberId          String
  member            Member        @relation(fields: [memberId], references: [id])
  accountNumber     String        @unique // হিসাব নং / FDR Certificate No (e.g., "FDR-1042-01")
  principalAmount   Decimal       @db.Decimal(15, 2)
  tenureMonths      Int           // 12, 24, 36, 60, 120
  interestRate      Decimal       @db.Decimal(5, 2)
  payoutMode        FdrPayoutMode @default(AT_MATURITY)
  accruedInterest   Decimal       @default(0.00) @db.Decimal(15, 2)
  interestPaidOut   Decimal       @default(0.00) @db.Decimal(15, 2)
  maturityAmount    Decimal       @db.Decimal(15, 2)
  lienLockedForLoan Boolean       @default(false) // Locked when an FDR-Backed Loan is active
  startDate         DateTime      @db.Date
  maturityDate      DateTime      @db.Date
  closedDate        DateTime?     @db.Date
  autoRenew         Boolean       @default(false)
  status            AccountStatus @default(ACTIVE)
  createdAt         DateTime      @default(now())
  updatedAt         DateTime      @updatedAt

  fdrLoans          LoanAccount[] @relation("BackedByFdr")

  @@index([memberId, status])
  @@index([maturityDate, status])
}

// ============================================================================
// 4. LOANS (RIN), ASSET LEASES (IJARA), GUARANTORS & SCHEDULES
// ============================================================================

enum LoanType {
  GENERAL_LOAN     // সাধারণ ঋণ (Receipt Codes 02, 03, 06)
  MSS_BACKED_LOAN  // মাসিক সঞ্চয়ের বিপরীতে ঋণ (After 36 paid installments)
  FDR_BACKED_LOAN  // স্থায়ী আমানত লোন (Receipt Codes 13 & 14)
  EMERGENCY_LOAN   // জরুরি ঋণ
}

enum InterestMethod {
  REDUCING_BALANCE
  FLAT_RATE
}

enum ContractLifecycleStatus {
  DRAFT
  PENDING_APPROVAL
  APPROVED
  ACTIVE
  OVERDUE
  DEFAULTER
  RESTRUCTURED
  SETTLED
  REPOSSESSED
  REJECTED
}

enum InstallmentFrequency {
  DAILY
  WEEKLY
  BI_WEEKLY
  MONTHLY
}

enum ScheduleRowStatus {
  PENDING
  PARTIAL
  PAID
  OVERDUE
  WAIVED
}

model LoanAccount {
  id                     String                  @id @default(cuid())
  memberId               String
  member                 Member                  @relation(fields: [memberId], references: [id])
  accountNumber          String                  @unique // হিসাব নং (e.g., "LN-1042-01" or "FDRLN-1042-01")
  loanType               LoanType                @default(GENERAL_LOAN)
  backedByFdrId          String?
  backedByFdr            FdrAccount?             @relation("BackedByFdr", fields: [backedByFdrId], references: [id])
  backedByTermDepositId  String?
  backedByTermDeposit    TermDepositAccount?     @relation("BackedByTermDeposit", fields: [backedByTermDepositId], references: [id])

  principalApproved      Decimal                 @db.Decimal(15, 2)
  principalDisbursed     Decimal                 @db.Decimal(15, 2)
  upfrontFeeDeducted     Decimal                 @default(0.00) @db.Decimal(15, 2)
  blockedSavingsLinkAmt  Decimal                 @default(0.00) @db.Decimal(15, 2) // Own Share/Savings locked
  principalPaid          Decimal                 @default(0.00) @db.Decimal(15, 2)
  principalOutstanding   Decimal                 @db.Decimal(15, 2)

  interestRate           Decimal                 @db.Decimal(5, 2) // e.g., 12.00% or 13.00%
  interestMethod         InterestMethod          @default(REDUCING_BALANCE)
  totalExpectedInterest  Decimal                 @db.Decimal(15, 2)
  accruedInterest        Decimal                 @default(0.00) @db.Decimal(15, 2)
  interestPaid           Decimal                 @default(0.00) @db.Decimal(15, 2)
  interestWaivedRebate   Decimal                 @default(0.00) @db.Decimal(15, 2)

  unpaidLoanFine         Decimal                 @default(0.00) @db.Decimal(15, 2) // Code 06
  finePaid               Decimal                 @default(0.00) @db.Decimal(15, 2)
  lppfContributionPaid   Decimal                 @default(0.00) @db.Decimal(15, 2) // Code 04

  installmentFrequency   InstallmentFrequency    @default(MONTHLY)
  tenureMonths           Int
  totalInstallments      Int
  monthlyInstallmentAmt  Decimal                 @db.Decimal(15, 2)
  paidInstallmentsCount  Int                     @default(0)
  consecutiveMissedCount Int                     @default(0) // >= 3 triggers DEFAULTER status & SMS/Email

  applicationDate        DateTime                @default(now()) @db.Date
  approvedAt             DateTime?
  approvedById           String?
  disbursementDate       DateTime?               @db.Date
  maturityDate           DateTime?               @db.Date
  settledDate            DateTime?               @db.Date
  lifecycleStatus        ContractLifecycleStatus @default(DRAFT)
  status                 AccountStatus           @default(ACTIVE)
  purpose                String?
  rejectionReason        String?
  createdAt              DateTime                @default(now())
  updatedAt              DateTime                @updatedAt

  guarantors             LoanGuarantor[]
  repaymentSchedule      LoanRepaymentSchedule[]

  @@index([memberId, lifecycleStatus])
  @@index([consecutiveMissedCount, status])
}

model LoanGuarantor {
  id                 String      @id @default(cuid())
  loanAccountId      String
  loanAccount        LoanAccount @relation(fields: [loanAccountId], references: [id], onDelete: Cascade)
  guarantorMemberId  String?     // Linked if guarantor is a CMCCUL member
  guarantorMember    Member?     @relation("GuarantorMember", fields: [guarantorMemberId], references: [id])
  guarantorName      String
  guarantorPhone     String
  guarantorNid       String?
  guarantorAddress   String?
  relationship       String?
  pledgedShareAmount Decimal     @default(0.00) @db.Decimal(15, 2) // Locked in Guarantor's ShareAccount
  pledgedSavingsAmt  Decimal     @default(0.00) @db.Decimal(15, 2) // Locked in Guarantor's SavingsAccount
  isLienActive       Boolean     @default(true)
  signedDeedDocUrl   String?
  signatureUrl       String?
  releasedAt         DateTime?
  createdAt          DateTime    @default(now())

  @@index([loanAccountId])
  @@index([guarantorMemberId, isLienActive])
}

model LoanRepaymentSchedule {
  id            String            @id @default(cuid())
  loanAccountId String
  loanAccount   LoanAccount       @relation(fields: [loanAccountId], references: [id], onDelete: Cascade)
  installmentNo Int
  billingYear   Int
  billingMonth  Int
  dueDate       DateTime          @db.Date // 10th of the month (shifted if holiday)
  principalDue  Decimal           @db.Decimal(15, 2)
  interestDue   Decimal           @db.Decimal(15, 2)
  totalDue      Decimal           @db.Decimal(15, 2)
  principalPaid Decimal           @default(0.00) @db.Decimal(15, 2)
  interestPaid  Decimal           @default(0.00) @db.Decimal(15, 2)
  fineAssessed  Decimal           @default(0.00) @db.Decimal(15, 2)
  finePaid      Decimal           @default(0.00) @db.Decimal(15, 2)
  status        ScheduleRowStatus @default(PENDING)
  isPaid        Boolean           @default(false)
  paidDate      DateTime?         @db.Date

  @@unique([loanAccountId, installmentNo])
  @@index([dueDate, status])
  @@index([billingYear, billingMonth, isPaid])
}

// 4B. Asset Lease / Hire Purchase (ইজারা / এইচপি - LeaseAccount)
enum LeaseOwnershipStatus {
  SAMITI_OWNED
  TRANSFERRED_TO_MEMBER
  REPOSSESSED
}

model LeaseAccount {
  id                   String                  @id @default(cuid())
  leaseNumber          String                  @unique // e.g., "LS-1042-01"
  memberId             String
  member               Member                  @relation(fields: [memberId], references: [id])
  assetName            String                  // e.g., "Bajaj RE 4-Stroke CNG", "Sewing Machine Industrial"
  assetCategory        String                  // "VEHICLE", "AGRI_MACHINERY", "COMMERCIAL_EQUIP", "ELECTRONICS"
  serialOrChassisNo    String?
  registrationNo       String?
  vendorName           String?
  assetCost            Decimal                 @db.Decimal(15, 2) // Purchase price paid by Samiti
  downPayment          Decimal                 @db.Decimal(15, 2) // Member Bayna / Security Deposit
  netFinancedAmount    Decimal                 @db.Decimal(15, 2) // assetCost - downPayment
  totalMarkupProfit    Decimal                 @db.Decimal(15, 2) // Total rental profit markup
  totalLeaseValue      Decimal                 @db.Decimal(15, 2) // netFinancedAmount + totalMarkupProfit
  buyoutResidualAmount Decimal                 @default(0.00) @db.Decimal(15, 2)
  rentalAmount         Decimal                 @db.Decimal(15, 2)
  rentalFrequency      InstallmentFrequency    @default(MONTHLY)
  totalRentals         Int
  paidRentalsCount     Int                     @default(0)
  totalPaid            Decimal                 @default(0.00) @db.Decimal(15, 2)
  principalRecovered   Decimal                 @default(0.00) @db.Decimal(15, 2)
  profitEarned         Decimal                 @default(0.00) @db.Decimal(15, 2)
  outstandingBalance   Decimal                 @db.Decimal(15, 2)
  unpaidLeaseFine      Decimal                 @default(0.00) @db.Decimal(15, 2)
  ownershipStatus      LeaseOwnershipStatus    @default(SAMITI_OWNED)
  lifecycleStatus      ContractLifecycleStatus @default(DRAFT)
  contractDocUrl       String?
  transferCertIssuedAt DateTime?
  disbursedAt          DateTime?               @db.Date
  maturityDate         DateTime?               @db.Date
  approvedById         String?
  createdAt            DateTime                @default(now())
  updatedAt            DateTime                @updatedAt

  rentalSchedule       LeaseRentalSchedule[]

  @@index([memberId, lifecycleStatus])
}

model LeaseRentalSchedule {
  id                String            @id @default(cuid())
  leaseAccountId    String
  leaseAccount      LeaseAccount      @relation(fields: [leaseAccountId], references: [id], onDelete: Cascade)
  installmentNo     Int
  dueDate           DateTime          @db.Date
  expectedPrincipal Decimal           @db.Decimal(15, 2)
  expectedProfit    Decimal           @db.Decimal(15, 2)
  expectedTotal     Decimal           @db.Decimal(15, 2)
  paidAmount        Decimal           @default(0.00) @db.Decimal(15, 2)
  fineAssessed      Decimal           @default(0.00) @db.Decimal(15, 2)
  finePaid          Decimal           @default(0.00) @db.Decimal(15, 2)
  status            ScheduleRowStatus @default(PENDING)
  paidAt            DateTime?

  @@unique([leaseAccountId, installmentNo])
  @@index([dueDate, status])
}

// ============================================================================
// 5. TWO-STAGE FIELD BATCHES, 15-CODE RECEIPTS, VOUCHERS & SUB-LEDGER
// ============================================================================

enum BatchStatus {
  OPEN
  SUBMITTED
  VERIFIED
  DISCREPANCY
}

// Stage 1 Field Officer Collection Batch (Before Manager Verification)
model CollectionBatch {
  id                 String      @id @default(cuid())
  batchNumber        String      @unique // e.g., "BATCH-20261111-FO1"
  officerId          String
  officer            User        @relation("BatchOfficer", fields: [officerId], references: [id])
  areaId             String?
  collectionDate     DateTime    @db.Date
  totalExpectedCash  Decimal     @default(0.00) @db.Decimal(15, 2)
  totalSubmittedCash Decimal     @default(0.00) @db.Decimal(15, 2)
  status             BatchStatus @default(OPEN)
  submittedAt        DateTime?
  verifiedById       String?
  verifiedBy         User?       @relation("BatchVerifier", fields: [verifiedById], references: [id])
  verifiedAt         DateTime?
  discrepancyNotes   String?
  createdAt          DateTime    @default(now())
  updatedAt          DateTime    @updatedAt

  items              CollectionBatchItem[]
  postedReceipts     CollectionReceipt[]

  @@index([officerId, collectionDate, status])
}

model CollectionBatchItem {
  id                  String          @id @default(cuid())
  idempotencyKey      String          @unique // Client-generated UUID for offline/retry safety
  batchId             String
  batch               CollectionBatch @relation(fields: [batchId], references: [id], onDelete: Cascade)
  memberId            String
  member              Member          @relation(fields: [memberId], references: [id])
  provisionalSlipNo   String          @unique
  paymentMode         PaymentMode     @default(CASH)
  externalTrxId       String?         // bKash / Nagad / Bank reference
  totalAmount         Decimal         @db.Decimal(15, 2)
  lineItemsJson       Json            // Array of { rowCode, subTypeKey, accountNumber, targetSubAccountId, amount }
  isPostedToLedger    Boolean         @default(false)
  postedReceiptId     String?         @unique
  collectedAt         DateTime        @default(now())
}

enum PaymentMode {
  CASH
  BANK_TRANSFER
  CHEQUE
  MFS_BKASH
  MFS_NAGAD
  MFS_ROCKET
}

enum ReceiptStatus {
  POSTED
  REVERSED
}

// The 15-Code Physical Collection Receipt (দৈনিক আদায় রশিদ)
model CollectionReceipt {
  id                    String            @id @default(cuid())
  idempotencyKey        String            @unique
  receiptNumber         String            @unique // রশিদ নং (e.g., "20268")
  scrollNumber          Int               // স্ক্রল নং (Sequential 1, 2, 3... per operational day)
  receiptDate           DateTime          @db.Date // তারিখ
  memberId              String
  member                Member            @relation(fields: [memberId], references: [id])
  totalAmount           Decimal           @db.Decimal(15, 2) // মোট টাকা
  amountInWordsEn       String            // Taka in Words (EN)
  amountInWordsBn       String            // টাকা (কথায়) (BN)
  paymentMode           PaymentMode       @default(CASH)
  bankOrMfsReference    String?
  collectorId           String
  collector             User              @relation("ReceiptCollector", fields: [collectorId], references: [id])
  reconciliationBatchId String?
  reconciliationBatch   CollectionBatch?  @relation(fields: [reconciliationBatchId], references: [id])
  status                ReceiptStatus     @default(POSTED)
  reversedReason        String?
  reversedById          String?
  reversedBy            User?             @relation("ReceiptReverser", fields: [reversedById], references: [id])
  reversedAt            DateTime?
  journalEntryId        String?           @unique
  remarks               String?
  createdAt             DateTime          @default(now())

  lineItems             ReceiptLineItem[]

  @@unique([receiptDate, scrollNumber])
  @@index([receiptDate])
  @@index([memberId, receiptDate])
  @@index([receiptNumber])
}

model ReceiptLineItem {
  id                 String            @id @default(cuid())
  receiptId          String
  receipt            CollectionReceipt @relation(fields: [receiptId], references: [id], onDelete: Cascade)
  rowCode            String            // "01" through "15"
  subTypeKey         String            // e.g., "SHARE_DEPOSIT", "FDR_DEPOSIT", "PASSBOOK_FEE", "FDR_LOAN_PRINCIPAL"
  accountNumber      String?           // হিসাব নং displayed in leftmost column of receipt
  targetSubAccountId String?           // UUID of specific Share/Savings/Loan/MSS/FDR/Lease record
  descriptionEn      String
  descriptionBn      String
  amount             Decimal           @db.Decimal(15, 2) // টাকা
  glAccountCode      String            // Credited Chart of Accounts code

  @@index([receiptId])
  @@index([rowCode])
  @@index([targetSubAccountId])
}

enum VoucherType {
  SAVINGS_WITHDRAWAL
  TERM_MATURITY_PAYOUT
  FDR_ENCASHMENT
  LOAN_DISBURSEMENT
  LEASE_ASSET_PURCHASE
  SHARE_REFUND
  LPPF_CLAIM_SETTLEMENT
  OFFICE_EXPENSE
  BANK_CONTRA
}

// Cash Outflow & Disbursement Voucher (প্রদান ও খরচ ভাউচার)
model PaymentVoucher {
  id              String        @id @default(cuid())
  idempotencyKey  String        @unique
  voucherNumber   String        @unique // ভাউচার নং
  voucherDate     DateTime      @db.Date
  voucherType     VoucherType
  memberId        String?
  member          Member?       @relation(fields: [memberId], references: [id])
  targetAccountId String?
  payeeName       String
  amount          Decimal       @db.Decimal(15, 2)
  amountInWordsEn String
  amountInWordsBn String
  paymentMode     PaymentMode   @default(CASH)
  chequeOrRefNo   String?
  narration       String
  debitGlCode     String
  creditGlCode    String
  preparedById    String
  preparedBy      User          @relation("VoucherPreparer", fields: [preparedById], references: [id])
  approvedById    String?
  approvedBy      User?         @relation("VoucherApprover", fields: [approvedById], references: [id])
  status          ReceiptStatus @default(POSTED)
  reversedReason  String?
  reversedAt      DateTime?
  journalEntryId  String?       @unique
  createdAt       DateTime      @default(now())

  @@index([voucherDate])
  @@index([memberId])
}

enum SubLedgerTxType {
  SHARE_DEPOSIT
  SHARE_REFUND
  SHARE_FINE_ASSESSED
  SHARE_FINE_PAID
  SAVINGS_DEPOSIT
  SAVINGS_WITHDRAWAL
  SAVINGS_INTEREST_CREDIT
  SAVINGS_FINE_ASSESSED
  SAVINGS_FINE_PAID
  TERM_INSTALLMENT_DEPOSIT
  TERM_MATURITY_PAYOUT
  FDR_OPEN_DEPOSIT
  FDR_INTEREST_PAYOUT
  FDR_ENCASHMENT
  LOAN_DISBURSEMENT
  LOAN_PRINCIPAL_REPAYMENT
  LOAN_INTEREST_PAYMENT
  LOAN_FINE_ASSESSED
  LOAN_FINE_PAID
  LPPF_CONTRIBUTION
  LPPF_WRITE_OFF
  LEASE_DOWN_PAYMENT
  LEASE_RENTAL_PAYMENT
  FEE_COLLECTION
  REVERSAL
}

// Append-Only Member Passbook & Sub-Account Ledger (Never UPDATE or DELETE)
model SubLedgerTransaction {
  id                    String          @id @default(cuid())
  voucherNo             String          // Receipt Number or Payment Voucher Number
  transactionType       SubLedgerTxType
  memberId              String
  member                Member          @relation(fields: [memberId], references: [id])
  referenceAccountType  String          // "SHARE", "SAVINGS", "TERM_DEPOSIT", "FDR", "LOAN", "LEASE"
  referenceAccountId    String          // UUID of the specific account
  referenceAccountNo    String          // Human-readable হিসাব নং
  rowCode               String?         // "01" - "15" if originated from CollectionReceipt
  debitAmount           Decimal         @default(0.00) @db.Decimal(15, 2)
  creditAmount          Decimal         @default(0.00) @db.Decimal(15, 2)
  balanceAfter          Decimal         @db.Decimal(15, 2) // Exact running balance of the sub-account
  paymentMethod         PaymentMode     @default(CASH)
  externalTrxId         String?
  collectedOrPreparedBy String
  actor                 User            @relation("SubLedgerActor", fields: [collectedOrPreparedBy], references: [id])
  reconciliationBatchId String?
  journalEntryId        String?
  remarks               String?
  createdAt             DateTime        @default(now())

  @@index([memberId, createdAt])
  @@index([referenceAccountId, createdAt])
  @@index([voucherNo])
}

// ============================================================================
// 6. DOUBLE-ENTRY GENERAL LEDGER (CHART OF ACCOUNTS & JOURNAL VOUCHERS)
// ============================================================================

enum GlCategory {
  ASSET
  LIABILITY
  EQUITY
  REVENUE
  EXPENSE
}

model GlAccount {
  id             String        @id @default(cuid())
  code           String        @unique // e.g., "1010", "2010", "4010"
  nameEn         String
  nameBn         String
  category       GlCategory
  parentCode     String?
  isSystemLocked Boolean       @default(true)
  currentBalance Decimal       @default(0.00) @db.Decimal(15, 2)
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt

  journalLines   JournalLine[]
}

model JournalEntry {
  id            String        @id @default(cuid())
  entryNumber   String        @unique // e.g., "JV-2026-00042"
  entryDate     DateTime      @db.Date
  referenceType String        // "COLLECTION_RECEIPT", "PAYMENT_VOUCHER", "BIANNUAL_INTEREST", "MANUAL_JV", "REVERSAL", "YEAR_END_CLOSING"
  referenceId   String?
  narration     String
  totalDebit    Decimal       @db.Decimal(15, 2)
  totalCredit   Decimal       @db.Decimal(15, 2) // Invariant: totalDebit == totalCredit
  isPosted      Boolean       @default(true)
  isReversed    Boolean       @default(false)
  createdById   String
  createdBy     User          @relation("JournalCreator", fields: [createdById], references: [id])
  createdAt     DateTime      @default(now())

  lines         JournalLine[]

  @@index([entryDate])
  @@index([referenceType, referenceId])
}

model JournalLine {
  id             String       @id @default(cuid())
  journalEntryId String
  journalEntry   JournalEntry @relation(fields: [journalEntryId], references: [id], onDelete: Restrict)
  glAccountCode  String
  glAccount      GlAccount    @relation(fields: [glAccountCode], references: [code])
  debit          Decimal      @default(0.00) @db.Decimal(15, 2)
  credit         Decimal      @default(0.00) @db.Decimal(15, 2)
  memberId       String?
  subAccountNo   String?
  lineNarration  String?

  @@index([journalEntryId])
  @@index([glAccountCode])
}

// ============================================================================
// 7. ACCESS CREDENTIALS VAULT, PENALTIES, NOTIFICATIONS & AUDIT LOGS
// ============================================================================

enum CredentialCategory {
  BANKING
  MFS_MERCHANT
  GOVT_PORTAL
  SMS_GATEWAY
  SERVER_IT
  SOCIAL_MEDIA
  OTHER
}

// Encrypted Operational Credentials Vault (AES-256-GCM)
model CredentialVault {
  id                   String             @id @default(cuid())
  title                String             // e.g., "Dutch-Bangla Bank Corporate Login", "SSL Wireless SMS API"
  category             CredentialCategory
  serviceUrl           String?
  usernameOrId         String
  encryptedSecret      String             // AES-256-GCM Ciphertext (Hex/Base64)
  iv                   String             // 12-byte Initialization Vector
  authTag              String             // 16-byte GCM Authentication Tag
  recoveryPhoneOrEmail String?
  notes                String?
  allowedRoles         Role[]             @default([SUPER_ADMIN])
  lastRotatedAt        DateTime           @default(now())
  updatedById          String
  updatedBy            User               @relation("CredentialUpdater", fields: [updatedById], references: [id])
  createdAt            DateTime           @default(now())
  updatedAt            DateTime           @updatedAt

  @@index([category])
}

// Idempotency Guard for Automated Monthly Fine Assessments (11th of Month)
model PenaltyAssessmentLog {
  id            String   @id @default(cuid())
  accountId     String
  accountType   String   // "LOAN", "TERM_DEPOSIT", "SHARE", "LEASE"
  billingYear   Int
  billingMonth  Int
  rowCode       String   // "05", "06", or "09"
  penaltyAmount Decimal  @db.Decimal(15, 2)
  assessedAt    DateTime @default(now())

  @@unique([accountId, billingYear, billingMonth, rowCode])
}

model NotificationLog {
  id               String   @id @default(cuid())
  memberId         String
  member           Member   @relation(fields: [memberId], references: [id])
  channel          String   // "SMS" or "EMAIL"
  recipientAddress String   // Mobile number or Email
  subject          String?
  messageBody      String
  triggerReason    String   // "DEFAULTER_3_MONTHS", "GUARANTOR_4_MONTHS", "INSTALLMENT_REMINDER", "RECEIPT_CONFIRMATION"
  deliveryStatus   String   // "SENT", "FAILED", "PENDING"
  providerResponse String?
  sentAt           DateTime @default(now())

  @@index([memberId, sentAt])
  @@index([triggerReason, deliveryStatus])
}

model AuditLog {
  id         String   @id @default(cuid())
  userId     String
  user       User     @relation(fields: [userId], references: [id])
  actorRole  Role
  action     String   // e.g., "CREATE_RECEIPT", "REVERSE_RECEIPT", "LOAN_APPROVED", "CREDENTIAL_REVEALED"
  entityType String
  entityId   String
  beforeData Json?
  afterData  Json?
  ipAddress  String?
  userAgent  String?
  createdAt  DateTime @default(now())

  @@index([createdAt])
  @@index([entityType, entityId])
  @@index([userId, action])
}
```

---

## 3. Pre-Seeded Chart of Accounts (`GlAccount` Master Table)

The `prisma/seed.ts` script must seed these exact Chart of Accounts heads so the 15-Code Receipt Engine, Payment Voucher Engine, and Financial Statements work out of the box:

### 3.1 Assets (`1000`–`1999`) — Normal Balance: **DEBIT**
| GL Code | English Account Name | Bengali Account Name | Mapped Receipt / Voucher Flow |
| :--- | :--- | :--- | :--- |
| `1010` | Cash in Hand (Main Vault) | হাতে নগদ (ক্যাশ তহবিল) | Debited on Cash Receipts; Credited on Cash Vouchers |
| `1020` | Cash at Bank (Operating Accounts) | ব্যাংক জমা (চলতি ও সঞ্চয়ী হিসাব) | Debited on Bank Transfers/Cheques; Credited on Bank Payouts |
| `1030` | MFS Merchant Wallet (bKash/Nagad) | মোবাইল ব্যাংকিং (বিকাশ/নগদ) | Debited on MFS Receipts |
| `1040` | Member Loans Receivable (General/MSS) | সদস্যদের নিকট ঋণ পাওনা (সাধারণ ও প্রকল্প) | Debited on Loan Disbursement; Credited on Code `02` |
| `1045` | FDR-Backed Loans Receivable | স্থায়ী আমানত (FDR) ঋণ পাওনা | Debited on FDR Loan Disbursement; Credited on Code `13` (`FDR_LOAN_PRINCIPAL`) |
| `1050` | Asset Lease / Hire Purchase Receivable | ইজারা ও এইচপি বাবদ পাওনা | Debited on Lease Asset Purchase; Credited on Lease Principal Recovery |
| `1060` | Accrued Fines & Penalties Receivable | বকেয়া জরিমানা প্রাপ্য হিসাব | Debited on 11th of month fine assessment (optional accrual) |
| `1080` | Office Furniture, Computers & Equipment | অফিস আসবাবপত্র ও কম্পিউটার | Fixed Assets on Balance Sheet |

### 3.2 Liabilities (`2000`–`2999`) — Normal Balance: **CREDIT**
| GL Code | English Account Name | Bengali Account Name | Mapped Receipt / Voucher Flow |
| :--- | :--- | :--- | :--- |
| `2010` | Member Share Capital | সদস্য শেয়ার মূলধন | Credited on Code `01`; Debited on Share Refund Voucher |
| `2020` | Member General Savings Liability | সাধারণ সঞ্চয় আমানত তহবিল | Credited on Code `07` & Bi-Annual Interest; Debited on Savings Withdrawal |
| `2030` | Term Deposit Liability (MSS & CESS) | মেয়াদী ও শিশু শিক্ষা সঞ্চয় তহবিল | Credited on Code `08`; Debited on Maturity Encashment |
| `2040` | Fixed Deposit (FDR) Liability | স্থায়ী আমানত (FDR) তহবিল | Credited on Code `11` (`FDR_DEPOSIT`); Debited on FDR Encashment |
| `2050` | Loan Protection Plan Fund (LPPF) Reserve | লোন নিরাপত্তা তহবিল (LPPF) | Credited on Code `04`; Debited on LPPF Death/Disability Claim Write-Off |
| `2060` | Samiti Development Fund | সমিতি উন্নয়ন তহবিল | Credited on Code `13` (`DEV_FUND`) |
| `2070` | Member Education & Welfare Fund | শিক্ষা ও কল্যাণ তহবিল | Credited on Code `14` (`EDU_FUND`) |
| `2080` | Co-operative Development Fund (Statutory 3%) | সমবায় উন্নয়ন তহবিল (সংবিধিবদ্ধ ৩%) | Credited during Year-End Closing (`3%` of Net Surplus) |
| `2090` | Dividend Payable to Members | প্রদেয় লভ্যাংশ তহবিল | Credited upon AGM Dividend Declaration |

### 3.3 Equity & Statutory Reserves (`3000`–`3999`) — Normal Balance: **CREDIT**
| GL Code | English Account Name | Bengali Account Name | Mapped Flow |
| :--- | :--- | :--- | :--- |
| `3010` | Statutory Reserve Fund (15% Mandatory) | সংবিধিবদ্ধ সংরক্ষিত তহবিল (১৫%) | Credited during Year-End Closing (`15%` of Net Surplus) |
| `3020` | Retained Earnings / General Reserve | পুঞ্জীভূত নিট উদ্বৃত্ত / সাধারণ সঞ্চিতি | Receives remaining Net Surplus at Year-End Closing |

### 3.4 Revenues / Incomes (`4000`–`4999`) — Normal Balance: **CREDIT**
| GL Code | English Account Name | Bengali Account Name | Mapped Receipt Code |
| :--- | :--- | :--- | :--- |
| `4010` | Loan Interest & Service Charge Income | ঋণের সুদ ও সেবা মূল্য আয় | Code `03` |
| `4015` | FDR-Backed Loan Interest Income | স্থায়ী আমানত ঋণের সুদ আয় | Code `14` (`FDR_LOAN_INTEREST`) |
| `4018` | Asset Lease Markup / Rental Profit Income | ইজারা মুনাফা ও ভাড়া আয় | Lease Rental Profit Component |
| `4020` | Share Fine Income | শেয়ারের জরিমানা আয় | Code `05` |
| `4030` | Loan Late Fee / Fine Income | ঋণের জরিমানা আয় | Code `06` |
| `4040` | Deposit / Savings Late Fee Income | সঞ্চয় ও প্রকল্পের জরিমানা আয় | Code `09` |
| `4050` | Admission & Loan Form Sales Income | ভর্তি ফি, ভর্তি ফরম ও লোন ফরম বিক্রি আয় | Code `10` |
| `4060` | Passbook & General Form Fee Income | পাশ বই ও ফরম বিক্রি আয় | Code `11` (`PASSBOOK_OR_FORM_FEE`) |
| `4065` | Duplicate Passbook & ID Card Income | ডুপ্লিকেট পাশ বই ও আইডি কার্ড ফি আয় | Code `12` |
| `4070` | Cheque Book Fee Income | চেক বই ফি আয় | Code `13` (`CHEQUE_BOOK_FEE`) |
| `4080` | Bank Interest & Investment Income | ব্যাংক সুদ ও বিনিয়োগ হতে আয় | Manual JV / Bank Reconciliation |
| `4090` | Miscellaneous Operating Income | বিবিধ/অন্যান্য আয় | Code `15` (`MISC_INCOME`) |

### 3.5 Operating & Financial Expenses (`5000`–`5999`) — Normal Balance: **DEBIT**
| GL Code | English Account Name | Bengali Account Name | Mapped Voucher Flow |
| :--- | :--- | :--- | :--- |
| `5010` | General Savings Interest Expense | সাধারণ সঞ্চয় সুদ খরচ | Bi-Annual Savings Interest Batch (June 30 & Dec 31) |
| `5020` | Term Deposit (MSS & CESS) Interest & Bonus Expense | মাসিক ও শিশু সঞ্চয় প্রকল্পের সুদ ও বোনাস খরচ | Term Deposit Maturity / Accrual |
| `5030` | Fixed Deposit (FDR) Interest Expense | স্থায়ী আমানত (FDR) সুদ খরচ | FDR Periodic or Maturity Interest Payout |
| `5035` | Early Settlement Loan Interest Rebate | ঋণ আগাম পরিশোধ সুদ মওকুফ | Early Loan Settlement Rebate |
| `5040` | Staff Salaries & Allowances | কর্মকর্তা ও কর্মচারীদের বেতন-ভাতা | Office Expense Voucher |
| `5050` | Office Rent, Electricity & Utilities | অফিস ভাড়া, বিদ্যুৎ ও ইউটিলিটি খরচ | Office Expense Voucher |
| `5060` | Printing, Passbooks, Receipts & Stationery | ছাপা, পাশবই, রশিদ ও স্টেশনারি খরচ | Office Expense Voucher |
| `5070` | AGM, Committee Meeting & Entertainment Expense | বার্ষিক সাধারণ সভা (AGM) ও আপ্যায়ন খরচ | Office Expense Voucher |
| `5080` | SMS Gateway, Software & IT Maintenance | এসএমএস, সফটওয়্যার ও আইটি রক্ষণাবেক্ষণ খরচ | Office Expense Voucher |
| `5090` | Audit Fee & Miscellaneous Expense | অডিট ফি ও বিবিধ অফিস খরচ | Office Expense Voucher |

---

## 4. PostgreSQL Immutability Trigger & Accounting Invariants

Include the following SQL migration in `prisma/migrations/0001_immutable_ledger_triggers/migration.sql` so that even direct SQL queries cannot delete or mutate financial ledger rows:

```sql
-- 1. Prevent DELETE on all core financial ledger tables
CREATE OR REPLACE FUNCTION prevent_financial_ledger_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION: Deleting rows from table % is strictly prohibited. Use a Reversal Transaction instead.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_no_delete_journal_entry
BEFORE DELETE ON "JournalEntry"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();

CREATE TRIGGER trg_no_delete_journal_line
BEFORE DELETE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();

CREATE TRIGGER trg_no_delete_sub_ledger
BEFORE DELETE ON "SubLedgerTransaction"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();

CREATE TRIGGER trg_no_delete_collection_receipt
BEFORE DELETE ON "CollectionReceipt"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();

CREATE TRIGGER trg_no_delete_payment_voucher
BEFORE DELETE ON "PaymentVoucher"
FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_delete();

-- 2. Prevent mutating monetary amounts on postedSubLedgerTransaction & JournalLine
CREATE OR REPLACE FUNCTION prevent_ledger_amount_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION: Updating posted financial ledger line items in % is prohibited.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_no_update_journal_line
BEFORE UPDATE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION prevent_ledger_amount_mutation();

CREATE TRIGGER trg_no_update_sub_ledger
BEFORE UPDATE ON "SubLedgerTransaction"
FOR EACH ROW EXECUTE FUNCTION prevent_ledger_amount_mutation();
```