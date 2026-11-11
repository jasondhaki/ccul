# 01 — Domain & Financial Rules Specification
## Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)

> **Claude Code Context Directive:**
> Load this specification file whenever generating or modifying financial calculation services (`src/lib/money.ts`, `src/lib/interest-calculator.ts`), receipt allocation engines, loan/lease amortization schedules, savings maturity calculators, penalty/defaulter cron jobs, or domain Zod validation schemas. Every formula and rule in this document is non-negotiable.

---

## 1. Organization Profile & Regulatory Ground Truth

### 1.1 Pre-Seeded Organization Metadata (`SystemSetting`)
* **Organization Name (English):** Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)
* **Organization Name (Bengali):** খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ
* **Registered Office Address (English):** 70-D/1, Indira Road (West Rajabazar), Sher-e-Bangla Nagar, Dhaka-1207
* **Registered Office Address (Bengali):** ৭০-ডি/১, ইন্দিরা রোড (পশ্চিম রাজাবাজার), শেরে-বাংলা নগর, ঢাকা-১২০৭
* **Official Contact Phone:** `01731402777`
* **Official Contact Email:** `mitobayee@yahoo.com`
* **Year of Establishment:** `1991` AD (স্থাপিত: ১৯৯১ খ্রীঃ)
* **Primary Registration Number:** `164/2001` (রেজিঃ- ১৬৪/২০০১)
* **Amended Registration Number:** `69/2010` (সংশোধিত রেজিঃ- ৬৯/২০১০)
* **Base Currency:** Bangladeshi Taka (`BDT` / `৳`)
* **Regulatory Framework:** Governed under the Bangladesh Co-operative Societies Act, 2001 (সমবায় সমিতি আইন, ২০০১ — সংশোধিত ২০০২ ও ২০১৩) and Co-operative Societies Rules, 2004 (সমবায় সমিতি বিধিমালা, ২০০৪).

---

## 2. Ubiquitous Domain Glossary

Standard LLMs default to Western retail banking terminology. In this codebase, **never** use `customer`, `client`, `checking_account`, or `emi_payment` as primary domain identifiers. Always enforce the exact domain mapping below:

| Local / Cooperative Term (EN & BN) | Codebase Entity / Identifier | Domain Definition |
| :--- | :--- | :--- |
| **Member** (`সদস্য` / *Sodossho*) | `Member` (`memberId`, `memberNumber`) | An enrolled co-operative shareholder belonging to a recognized Christian Parish/Church (`মণ্ডলী`) who holds at least one Share Account and one General Savings Account. |
| **Parish / Church** (`মণ্ডলী` / *Mondoli*) | `churchName` | The specific Christian church or parish the member belongs to (e.g., Tejgaon Catholic Church, West Rajabazar Baptist Church). Mandatory KYC attribute. |
| **Passbook Number** (`পাশবই নং`) | `passbookNumber` | Physical passbook serial number issued to a member recording their share, savings, and loan transactions. |
| **Share Capital** (`শেয়ার মূলধন` / *Share Deposit*) | `ShareAccount` (Receipt Code `01`) | Equity ownership units in CMCCUL. Each share has a face value of $100.00\text{ BDT}$ (`shareUnitValue`). Qualifying share balance determines loan eligibility and annual dividend payout. |
| **General Savings** (`সাধারণ সঞ্চয়ী হিসাব` / *Sadharon Sanchay*) | `SavingsAccount` (Receipt Code `07`) | Primary liquid savings account opened upon enrollment (minimum initial deposit $20.00\text{ BDT}$). Earns bi-annual simple interest calculated on the 5th-to-last-day minimum monthly balance. |
| **Monthly Savings Scheme — MSS** (`মাসিক সঞ্চয় প্রকল্প` / *DPS*) | `TermDepositAccount` (`MONTHLY_SAVINGS_SCHEME`, Code `08`) | Recurring monthly contractual deposit for $5\text{ Years}$ ($60\text{ installments}$) or $10\text{ Years}$ ($120\text{ installments}$) earning compound interest plus a maturity completion bonus. |
| **Child Education Savings Scheme — CESS** (`শিশু শিক্ষা সঞ্চয়ী প্রকল্প`) | `TermDepositAccount` (`CHILD_EDUCATION_SAVINGS`, Code `08`) | Long-term monthly deposit scheme ($14\text{ Years}$ / $168\text{ installments}$ or $21\text{ Years}$ / $252\text{ installments}$) for children aged $1\text{ day}$ to $12\text{ years}$ at enrollment. |
| **Fixed Deposit Receipt — FDR** (`স্থায়ী আমানত` / *FDR*) | `FdrAccount` (Receipt Code `11`) | Lump-sum term deposit locked for $1, 2, 3, 5,$ or $10\text{ years}$ with configurable interest payout frequency (`AT_MATURITY`, `MONTHLY`, `QUARTERLY`, `YEARLY`). |
| **Cooperative Loan** (`ঋণ` / *Rin*) | `LoanAccount` (Codes `02`, `03`, `06`, `13`, `14`) | Credit facility disbursed to a member (`GENERAL_LOAN`, `MSS_BACKED_LOAN`, `FDR_BACKED_LOAN`, `EMERGENCY_LOAN`). |
| **Asset Lease / Hire Purchase** (`ইজারা / এইচপি` / *Ijara*) | `LeaseAccount` | Asset-backed financing where CMCCUL purchases a productive asset (e.g., vehicle, machinery, electronics) and leases it to a member until $100\%$ of rentals and buyout value are settled. |
| **Installment** (`কিস্তি` / *Kisti*) | `LoanRepaymentSchedule` / `TermInstallmentSchedule` | A scheduled periodic payment of loan principal + service charge, lease rental, or scheme deposit. |
| **Guarantor** (`জামিনদার` / *Jaminodar*) | `LoanGuarantor` | A fellow CMCCUL member (or verified external surety) who pledges their own Share or Savings balance as collateral (`lienLockedAmount`) against a borrower's loan. |
| **Lien / Security Lock** (`জামানত লক`) | `lienLockedAmount` | The portion of a member's or guarantor's Share, Savings, MSS, or FDR balance frozen against an active loan. Cannot be withdrawn until released. |
| **Loan Protection Plan Fund — LPPF** (`লোন নিরাপত্তা তহবিল`) | `lppfContributionPaid` (Receipt Code `04`, GL `2050`) | Cooperative mutual risk/insurance reserve fund. If a borrower dies or suffers permanent total disability, their remaining loan balance is settled against this reserve. |
| **Daily Collection Receipt** (`আদায় রশিদ`) | `CollectionReceipt` & `ReceiptLineItem` | The standardized 15-code cash/bank inflow voucher mirroring CMCCUL's physical printed receipt book. |
| **Daily Scroll Number** (`স্ক্রল নং`) | `scrollNumber` | Sequential counter (`1, 2, 3...`) assigned to each receipt within a single operational date to reconcile with the physical Daily Cash Scroll Book (`দৈনিক স্ক্রল বহি`). |
| **Payment Voucher** (`প্রদান ভাউচার`) | `PaymentVoucher` | Outflow voucher used for savings withdrawals, loan disbursements, maturity encashments, share refunds, and office operating expenses. |

---

## 3. Monetary Representation, Precision & Rounding Rules

### 3.1 Strict Prohibition of IEEE 754 Floating-Point Math
1. **Zero Native Float Math:** Never use standard JavaScript `number` arithmetic (`+`, `-`, `*`, `/`) for currency calculations, interest accrual, or balance mutations (`0.1 + 0.2 === 0.30000000000000004` is strictly unacceptable in financial ledgers).
2. **Database Representation:** Every monetary column in PostgreSQL and Prisma must be defined as `@db.Decimal(15, 2)` (supporting up to $9,999,999,999,999.99\text{ BDT}$ with exactPoisha precision, where $1.00\text{ BDT} = 100\text{ Poisha}$). Interest and percentage rates must use `@db.Decimal(5, 2)`.
3. **Application Layer Math (`src/lib/money.ts`):**
   * All calculations must use `Decimal.js` configured globally with:
     ```ts
     Decimal.set({
       precision: 28,
       rounding: Decimal.ROUND_HALF_UP, // Standard commercial rounding (>= 0.5 rounds up)
     });
     ```
   * Intermediate interest and amortization divisions must maintain full $28$-digit precision in memory and only round to $2$ decimal places (`.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)`) at the final posting or schedule row boundary.
   * For integer Poisha verification in unit tests, $1\text{ BDT} = 100\text{ Poisha}$ (`amountInPoisha = decimalAmount.mul(100).toNumber()`).

### 3.2 Installment (`Kisti`) Rounding & Last-Installment Adjustment Rule
When generating a loan amortization schedule or lease rental schedule of $N$ installments for a total principal $P$:
1. Each regular installment ($i \in \{1, 2, \dots, N-1\}$) has its principal component rounded to the nearest whole Taka (or $2$ decimal places per product setting) using `ROUND_HALF_UP`:
   $$P_i = \text{round}\left(\frac{P}{N}\right) \quad \text{for } i = 1, \dots, N-1$$
2. The final installment ($i = N$) **must** absorb any cumulative rounding discrepancy so the sum of scheduled principal across all $N$ rows equals the exact disbursed principal $P$ with zero drift:
   $$P_N = P - \sum_{i=1}^{N-1} P_i$$
3. Invariant assertion required before saving any schedule to the database:
   $$\sum_{i=1}^{N} P_i = P_{\text{disbursed}}$$

### 3.3 Bangladeshi Formatting & Bilingual Numeral Rules
1. **South Asian Digit Grouping (Lakh / Crore):**
   * Always format currency using the Indian/Bangladeshi numbering system (`#,##,##,###.00`), where a comma is placed after the first three digits from the right, and every two digits thereafter:
     * English (`en`): `৳ 12,50,000.00`
     * Bengali (`bn`): `৳ ১২,৫০,০০০.০০`
2. **Input Numeral Normalization:**
   * Accountants frequently type Bengali digits (`০ ১ ২ ৩ ৪ ৫ ৬ ৭ ৮ ৯`) using Avro or Bijoy keyboards. Every numeric input handler must normalize Bengali Unicode digits (`\u09E6`–`\u09EF`) to standard ASCII (`0`–`9`) prior to Zod validation or `Decimal` instantiation.
3. **Automated Amount-in-Words (`Taka in Words` / `টাকা কথায়`):**
   * Every `CollectionReceipt` and `PaymentVoucher` stores both `amountInWordsEn` and `amountInWordsBn` using Crore (`কোটি`), Lakh (`লক্ষ`), Thousand (`হাজার`), Hundred (`শত`), Taka (`টাকা`), and Poisha (`পয়সা`).
   * Example (`3240.00`):
     * `en`: `"Three Thousand Two Hundred Forty Taka Only"`
     * `bn`: `"তিন হাজার দুইশত চল্লিশ টাকা মাত্র"`

---

## 4. The 15-Code Physical Receipt Engine (`দৈনিক আদায় রশিদ`)

The CMCCUL physical receipt (`রশিদ`) contains $15$ standardized collection rows. Every collection receipt processed in the system maps line items strictly through this table:

| Row Code (EN / BN) | English Description | Bengali Description (on Receipt) | Target Sub-Ledger Entity | Credited GL Account Code & Head | Sub-Type Disambiguation (`subTypeKey`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`01` / `০১`** | Share Deposit | শেয়ার জমা | `ShareAccount` | `2010` — Member Share Capital | `SHARE_DEPOSIT` |
| **`02` / `০২`** | Loan Repayment (Principal) | ঋণ ফেরত | `LoanAccount` (`GENERAL` / `MSS` / `EMERGENCY`) | `1040` — Member Loans Receivable | `LOAN_PRINCIPAL` |
| **`03` / `০৩`** | Loan Interest / Service Charge | ঋণের সুদ/সেবা মূল্য | `LoanAccount` | `4010` — Loan Interest & Service Charge Income | `LOAN_INTEREST` |
| **`04` / `০৪`** | Loan Protection Plan Fund (LPPF) | লোন নিরাপত্তা তহবিল (LPPF) | `LoanAccount` (`lppfContributionPaid`) | `2050` — LPPF Reserve Fund | `LPPF_CONTRIBUTION` |
| **`05` / `০৫`** | Share Fine | শেয়ারের জরিমানা | `ShareAccount` (`unpaidShareFine`) | `4020` — Share Fine Income | `SHARE_FINE` |
| **`06` / `০৬`** | Loan Fine / Late Fee | ঋণের জরিমানা | `LoanAccount` (`unpaidLoanFine`) | `4030` — Loan Late Fee Income | `LOAN_FINE` |
| **`07` / `০৭`** | General Savings Deposit | সঞ্চয় জমা | `SavingsAccount` | `2020` — Member General Savings Liability | `GENERAL_SAVINGS_DEPOSIT` |
| **`08` / `০৮`** | Child / Monthly Savings Scheme | শিশু/মাসিক সঞ্চয় প্রকল্প | `TermDepositAccount` (`MSS` or `CESS`) | `2030` — Term Deposit Liability (MSS/CESS) | `MSS_DEPOSIT` or `CESS_DEPOSIT` |
| **`09` / `০৯`** | Deposit / Savings Fine | জমার উপর জরিমানা | `SavingsAccount` or `TermDepositAccount` | `4040` — Savings Late Fee Income | `SAVINGS_FINE` or `TERM_DEPOSIT_FINE` |
| **`10` / `১০`** | Admission Fee / Admission or Loan Form | ভর্তি ফি/ভর্তি ফরম/লোন ফরম | Member Fee Ledger | `4050` — Admission & Form Sales Income | `ADMISSION_FEE`, `ADMISSION_FORM`, or `LOAN_FORM` |
| **`11` / `১১`** | Passbook / Form / Fixed Deposit (FDR) | পাশ বই/ফরম/স্থায়ী আমানত | `FdrAccount` or Member Fee Ledger | If `FDR_DEPOSIT` $\rightarrow$ `2040` (FDR Liability)<br>If `PASSBOOK_FEE` $\rightarrow$ `4060` (Passbook Fee Income) | `FDR_DEPOSIT` or `PASSBOOK_FEE` |
| **`12` / `১২`** | Duplicate Passbook / ID Card | ডুপ্লিকেট পাশ বই/আইডি কার্ড | Member Fee Ledger | `4065` — Duplicate Passbook & ID Card Income | `DUPLICATE_PASSBOOK` or `ID_CARD_FEE` |
| **`13` / `১৩`** | Dev Fund / Cheque Book / FDR Loan Recovery | উন্নয়ন/চেক বই/স্থায়ী আমানত লোন আদায় | `LoanAccount` (`FDR_BACKED_LOAN`) or Fund Ledger | If `FDR_LOAN_PRINCIPAL` $\rightarrow$ `1045` (FDR Loans Receivable)<br>If `DEV_FUND` $\rightarrow$ `2060` (Development Fund)<br>If `CHEQUE_BOOK` $\rightarrow$ `4070` (Cheque Book Fee) | `FDR_LOAN_PRINCIPAL`, `DEV_FUND`, or `CHEQUE_BOOK_FEE` |
| **`14` / `১৪`** | Education Fund / FDR Loan Interest Recovery | শিক্ষা তহবিল/স্থায়ী আমানতের সুদ আদায় | `LoanAccount` (`FDR_BACKED_LOAN`) or Fund Ledger | If `FDR_LOAN_INTEREST` $\rightarrow$ `4015` (FDR Loan Interest Income)<br>If `EDU_FUND` $\rightarrow$ `2070` (Education Fund) | `FDR_LOAN_INTEREST` or `EDU_FUND` |
| **`15` / `--`** | Others (Miscellaneous) | অন্যান্য | Miscellaneous Ledger (with Lease Rental option) | If `MISC_INCOME` $\rightarrow$ `4090` (Misc Operating Income)<br>If `LEASE_RENTAL` $\rightarrow$ `1050` / `4080` (Lease Receivable / Income) | `MISC_INCOME` or `LEASE_RENTAL` |

### 4.1 Multi-Account & Split-Row Resolution Rules
1. **Auto-Population:** Selecting a `Member` automatically binds the member's default active account number (`হিসাব নং`) to each row (`01` $\rightarrow$ `SH-{memberNo}`, `02–04, 06` $\rightarrow$ active `LN-{memberNo}`, `07` $\rightarrow$ `GS-{memberNo}`, `08–09` $\rightarrow$ active `MSS/CESS`).
2. **Multiple Accounts on Same Code (`[+ Split Row]`):** A member may hold two active `TermDepositAccount` records (e.g., one MSS account for themselves and one CESS account for their child, both under Code `08`), or pay both an `FDR_DEPOSIT` and a `PASSBOOK_FEE` under Code `11`. The `ReceiptLineItem` table allows multiple rows with the same `rowCode` on a single `CollectionReceipt`, differentiated by `targetSubAccountId` and `subTypeKey`.

---

## 5. Member Enrollment, Share Capital & Nominee Rules

### 5.1 KYC & Identification Rules
1. **Member Number (`memberNumber`):** Unique human-readable code (supports legacy numeric strings like `"1042"` for migrated paper records and formatted prefixes like `"M-1042"`).
2. **National ID / Birth Certificate Validation (`nidOrBirthCertNo`):**
   * Must match one of the three valid Bangladesh government numeric formats:
     * **10 digits:** Smart NID Card (`^\d{10}$`)
     * **13 digits:** Classic NID without 4-digit birth year (`^\d{13}$`)
     * **17 digits:** Classic NID with 4-digit birth year or 17-digit Birth Registration Number (`^\d{17}$`)
3. **Bangladesh Mobile Number Validation (`mobileNumber`):**
   * Must match `^01[3-9]\d{8}$` (11 digits starting with `013`, `014`, `015`, `016`, `017`, `018`, or `019`).
4. **Nominee Allocation Invariant:**
   * Each member (and optionally each individual deposit account) can have $n \in \{1, 2, 3\}$ nominees.
   * The sum of `sharePercentage` across all nominees for that member must equal exactly $100.00\%$:
     $$\sum_{i=1}^{n} \text{sharePercentage}_i = 100.00 \quad \text{where } 1 \le n \le 3$$

### 5.2 Share Capital (`শেয়ার হিসাব` — Code `01`) Mechanics
1. **Unit Face Value:** Each share is valued at $100.00\text{ BDT}$ (`SystemSetting.shareUnitValue`).
2. **Share Count Calculation:**
   $$\text{totalShares} = \left\lfloor \frac{\text{totalBalance}}{\text{shareUnitValue}} \right\rfloor$$
   Share deposits (`Code 01`) should be multiples of $100.00\text{ BDT}$ (validated in UI with an admin override option for historical migration balances).
3. **Mandatory Monthly Share Contribution & Share Fine (`Code 05`):**
   * Active members are expected to maintain regular share contributions (or minimum share-to-loan ratio). If a member misses their mandatory monthly share deposit past the 10th of the month (when configured as mandatory), a Share Fine (`Code 05`) is assessed on the 11th and tracked in `ShareAccount.unpaidShareFine`.
4. **Share Withdrawal / Refund Restriction:**
   * Share capital cannot be withdrawn via routine savings withdrawal. It can only be refunded via a `SHARE_REFUND` Payment Voucher upon membership termination or special Board approval, and **only** if:
     $$\text{ShareAccount.lienLockedAmount} = 0.00 \quad \text{and} \quad \text{Member has zero active loans or guarantees}$$

---

## 6. Savings & Deposit Schemes — Mathematical Specifications

### 6.1 General Savings Account (`সাধারণ সঞ্চয়ী হিসাব` — Code `07`)

1. **Minimum Opening & Maintaining Balance:**
   * Minimum initial deposit at enrollment: $20.00\text{ BDT}$ (`generalSavingsMinDeposit`).
   * Maximum withdrawable amount at any time:
     $$\text{MaxWithdrawable} = \max\left(0, \text{currentBalance} - \text{lienLockedAmount} - \text{unpaidDepositFine} - 20.00\right)$$
     *(The $20.00\text{ BDT}$ minimum balance can only be withdrawn when closing the account permanently).*

2. **The 5th-to-Last-Day-of-Month Minimum Balance Rule (Bangladesh Bank / Co-operative Standard):**
   * Interest on General Savings is **not** calculated on average daily balance or end-of-month balance. It is strictly calculated on the **lowest closing balance held between the 5th day and the last calendar day of each month**.
   * Formally, for any calendar month $m \in \{1, 2, \dots, 12\}$ in year $Y$, let $T_m \in \{28, 29, 30, 31\}$ be the last calendar day of month $m$, and let $D_m$ be the qualifying date window:
     $$D_m = \{5, 6, 7, \dots, T_m\}$$
   * Let $B(d)$ be the end-of-day closing balance of the account on calendar day $d \in D_m$ (recorded in `SavingsDailyBalance`).
   * The **Monthly Qualifying Minimum Balance** $M_m$ for month $m$ is:
     $$M_m = \min_{d \in D_m} B(d)$$
   * **Operational Consequences of this Formula:**
     * Any deposit made on days $1, 2, 3, 4,$ or $5$ increases $B(5)$ and therefore counts toward $M_m$ (provided it is not withdrawn later in the month).
     * Any deposit made on day $6$ through $T_m$ **does not** increase $M_m$ for month $m$, because $B(5)$ (before the deposit) remains lower.
     * Any withdrawal made on day $5$ through $T_m$ immediately reduces the subsequent daily closing balances, lowering $M_m$ to the lowest trough reached during $D_m$.

3. **Bi-Annual Simple Interest Calculation (Posted June 30 & December 31):**
   * Let $r_{\text{annual}}$ be the annual interest rate in decimal form (default $6.00\% \implies r_{\text{annual}} = 0.06$).
   * Each qualifying month earns $\frac{r_{\text{annual}}}{12}$ simple interest on $M_m$:
     $$\text{MonthlyInterest}_m = M_m \times \frac{r_{\text{annual}}}{12}$$
   * **First Half-Year Accrual (`JAN_JUN`, posted June 30):**
     $$I_{\text{JAN\_JUN}} = \text{round}\left( \sum_{m=1}^{6} \left( M_m \times \frac{r_{\text{annual}}}{12} \right), 2 \right)$$
   * **Second Half-Year Accrual (`JUL_DEC`, posted December 31):**
     $$I_{\text{JUL\_DEC}} = \text{round}\left( \sum_{m=7}^{12} \left( M_m \times \frac{r_{\text{annual}}}{12} \right), 2 \right)$$
   * Upon Manager approval of the bi-annual batch, $I$ is credited directly to `SavingsAccount.currentBalance`, logged in `SavingsInterestPosting` with the JSON breakdown of $\{M_1, \dots, M_6\}$, and posted to the General Ledger:
     * **Debit:** `5010 - Savings Interest Expense`
     * **Credit:** `2020 - Member General Savings Liability`

---

### 6.2 Monthly Savings Scheme — MSS (`মাসিক সঞ্চয় প্রকল্প` — Code `08`)

1. **Supported Parameters:**
   * **Tenures:** $5\text{ Years}$ ($N = 60\text{ monthly installments}$) and $10\text{ Years}$ ($N = 120\text{ monthly installments}$).
   * **Standard Monthly Installment Tiers ($P$):** $200, 500, 1000, 2000, 5000\text{ BDT}$ (plus custom tiers defined in `SchemeProductConfig`).
2. **Dual Maturity Value Calculation Modes:**
   * **Mode A — Bylaw Slab Lookup Mode (Default for exact printed chart parity):**
     Uses `SchemeProductConfig.guaranteedMaturityAmt` configured by Admin for the exact $(P, N)$ slab:
     $$\text{Total Principal} = P \times N$$
     $$\text{Total Interest + Bonus} = \text{guaranteedMaturityAmt} - (P \times N)$$
   * **Mode B — Exact Monthly Compounding Formula + Bonus (Annuity Due):**
     For monthly installment $P$, annual interest rate $r$ (in decimal), total months $N$, and maturity completion bonus $B_{\text{bonus}}$:
     $$A_{\text{maturity}} = \text{round}\left( P \times \left[ \frac{\left(1 + \frac{r}{12}\right)^N - 1}{\frac{r}{12}} \right] \times \left(1 + \frac{r}{12}\right) + B_{\text{bonus}}, 2 \right)$$
3. **Premature Encashment (Early Closure) Rules:**
   * **Closed before $12\text{ months}$ ($< 12$ paid installments):**
     $$\text{Payout} = \text{principalDeposited} - \text{unpaidLateFine} \quad (0\%\text{ interest})$$
   * **Closed at or after $12\text{ months}$ but prior to maturity ($12 \le \text{paidInstallmentsCount} < N$):**
     Interest is recalculated using the standard General Savings annual simple interest rate $r_{\text{gs}}$ (default $6.00\%$) on the accumulated principal balance over the completed months, with $B_{\text{bonus}} = 0$:
     $$I_{\text{early}} = \text{round}\left( P \times \frac{r_{\text{gs}}}{12} \times \frac{k(k + 1)}{2}, 2 \right) \quad \text{where } k = \text{paidInstallmentsCount}$$
     $$\text{Payout} = \text{principalDeposited} + I_{\text{early}} - \text{unpaidLateFine}$$

---

### 6.3 Child Education Savings Scheme — CESS (`শিশু শিক্ষা সঞ্চয়ী প্রকল্প` — Code `08`)

1. **Strict Child Age Eligibility Rule ($1\text{ Day}$ to $12\text{ Years}$):**
   * At the date of account enrollment (`startDate`), the child beneficiary's age must satisfy:
     $$1\text{ day} \le \left(\text{startDate} - \text{childDateOfBirth}\right) \le 12\text{ years } (4383\text{ days inclusive of leap days})$$
   * More precisely, using calendar date math:
     * `childDateOfBirth` must be strictly before `startDate` ($\ge 1\text{ day old}$).
     * `startDate` must be on or before the child's $12\text{th}$ birthday (`addYears(childDateOfBirth, 12)`).
   * If the child is over $12\text{ years}$ old, enrollment must be rejected by both client and server Zod validators with the bilingual error:
     * `en`: `"Child age must be between 1 day and 12 years at enrollment."`
     * `bn`: `"ভর্তির সময় শিশুর বয়স ১ দিন থেকে ১২ বছরের মধ্যে হতে হবে।"`
2. **Mandatory KYC Document:**
   * `birthCertOrSchoolDocUrl` (Digital scan/photo of Birth Registration Certificate `জন্মনিবন্ধন সনদ` or School Admission Proof `স্কুলের ভর্তির প্রমাণপত্র`) is mandatory when `schemeType === 'CHILD_EDUCATION_SAVINGS'`.
3. **Supported Tenures:**
   * $14\text{ Years}$ ($N = 168\text{ monthly installments}$)
   * $21\text{ Years}$ ($N = 252\text{ monthly installments}$)
4. **Maturity & Premature Encashment:** Follows the same dual calculation engine and premature encashment rules as MSS (Section 6.2).

---

### 6.4 Fixed Deposit Receipt — FDR (`স্থায়ী আমানত` — Codes `11`, `13`, `14`)

1. **Supported Tenures:** $12, 24, 36, 60,$ or $120\text{ months}$ ($1, 2, 3, 5, 10\text{ years}$).
2. **Interest Calculation by Payout Mode (`FdrPayoutMode`):**
   Let $P_{\text{FDR}}$ be `principalAmount`, $r_{\text{FDR}}$ be the annual rate in decimal, and $T_{\text{months}}$ be `tenureMonths`:
   * **`MONTHLY` Payout:**
     $$\text{MonthlyPayout} = \text{round}\left(P_{\text{FDR}} \times \frac{r_{\text{FDR}}}{12}, 2\right)$$
   * **`QUARTERLY` Payout:**
     $$\text{QuarterlyPayout} = \text{round}\left(P_{\text{FDR}} \times \frac{r_{\text{FDR}}}{4}, 2\right)$$
   * **`YEARLY` Payout:**
     $$\text{YearlyPayout} = \text{round}\left(P_{\text{FDR}} \times r_{\text{FDR}}, 2\right)$$
   * **`AT_MATURITY` Payout:**
     $$\text{MaturityAmount} = \text{round}\left(P_{\text{FDR}} \times \left(1 + r_{\text{FDR}} \times \frac{T_{\text{months}}}{12}\right), 2\right)$$
     *(Or annual compounding if configured on the FDR scheme slab).*
3. **FDR Lien Locking:**
   * When a member takes an `FDR_BACKED_LOAN` against an FDR, `FdrAccount.lienLockedForLoan` is set to `true` and `status` is set to `LIEN_LOCKED`.
   * A `LIEN_LOCKED` FDR **cannot** be encashed or closed until the linked `LoanAccount` has `principalOutstanding == 0.00` and `status == 'CLOSED'`.

---

## 7. Loan (`ঋণ`) & Asset Lease (`ইজারা`) Mechanics

### 7.1 Loan Product Eligibility & Security Rules

| Loan Type (`LoanType`) | Eligibility & Prerequisites | Maximum Loan Limit | Receipt Codes Used |
| :--- | :--- | :--- | :--- |
| **`GENERAL_LOAN`** (`সাধারণ ঋণ`) | Active member; holds minimum required Share Capital ratio (default $\ge 10\%$ of requested loan amount in `ShareAccount`); provides $\ge 1$ Guarantor(s) covering $100\%$ of principal. | Up to member's credit limit & total pledged Share + Savings + Guarantor coverage. | Principal: `02`<br>Interest: `03`<br>LPPF: `04`<br>Fine: `06` |
| **`MSS_BACKED_LOAN`** (`মাসিক সঞ্চয়ের বিপরীতে ঋণ`) | Linked `TermDepositAccount` (`MSS` or `CESS`) must have completed at least **$3\text{ Years}$ ($36\text{ paid installments}$)**: $\text{paidInstallmentsCount} \ge 36$. | Up to $80\%$ (configurable $75\%\text{–}90\%$) of `principalDeposited`. Locks the MSS/CESS account (`lienLockedAmount`). | Principal: `02`<br>Interest: `03`<br>Fine: `06` |
| **`FDR_BACKED_LOAN`** (`স্থায়ী আমানত লোন`) | Active, unencumbered `FdrAccount` owned by the member. | Up to $85\%$ (configurable $80\%\text{–}90\%$) of `FdrAccount.principalAmount`. Marks FDR as `LIEN_LOCKED`. | Principal: `13` (`FDR_LOAN_PRINCIPAL`)<br>Interest: `14` (`FDR_LOAN_INTEREST`) |
| **`EMERGENCY_LOAN`** (`জরুরি ঋণ`) | Short-term urgent credit facility for active members in good standing. | Configurable cap (e.g., $10,000\text{–}50,000\text{ BDT}$), tenure $3\text{–}12\text{ months}$. | Principal: `02`<br>Interest: `03`<br>Fine: `06` |

### 7.2 Guarantor & Lien Locking Rules (`জামিনদার ও জামানত লক`)
1. **100% Collateral Coverage Requirement for `GENERAL_LOAN`:**
   Before a General Loan of principal $P_{\text{loan}}$ can transition to `ACTIVE` (Disbursed), the sum of the borrower's own pledged Share/Savings and all attached `LoanGuarantor` pledges must cover at least $100\%$ of the loan principal:
   $$\text{BorrowerPledgedShares} + \text{BorrowerPledgedSavings} + \sum_{g=1}^{k} \left(\text{pledgedShareAmount}_g + \text{pledgedSavingsAmt}_g\right) \ge P_{\text{loan}}$$
2. **Available Lien Capacity Check:**
   A member or guarantor can only pledge unencumbered funds:
   $$\text{AvailableToPledge} = \text{AccountBalance} - \text{ExistingLienLockedAmount}$$
3. **Atomic Lien Enforcement on Disbursement & Release on Settlement:**
   * Upon loan disbursement, the pledged amounts are atomically added to `ShareAccount.lienLockedAmount` and/or `SavingsAccount.lienLockedAmount` of the borrower and each guarantor.
   * Any withdrawal attempt on a Share or Savings account enforces:
     $$\text{WithdrawableAmount} \le \text{CurrentBalance} - \text{LienLockedAmount}$$
   * When `LoanAccount.principalOutstanding` reaches $0.00\text{ BDT}$ and the loan is marked `CLOSED`, the system automatically decrements `lienLockedAmount` on the borrower's and guarantors' accounts and sets `LoanGuarantor.isLienActive = false`.

### 7.3 Loan Interest & Amortization Formulas

CMCCUL supports two calculation methods (`InterestMethod`):

#### A. Reducing / Declining Balance Method (`REDUCING_BALANCE` — Default)
Let $P$ be the loan principal, $r_{\text{annual}}$ be the annual interest rate in percentage (e.g., $12.00\%$), $n$ be `tenureMonths`, and $r_m = \frac{r_{\text{annual}}}{12 \times 100}$ be the monthly interest rate:
1. **Standard Equal Monthly Installment (EMI) Formula:**
   $$\text{EMI} = \text{round}\left( P \times r_m \times \frac{(1 + r_m)^n}{(1 + r_m)^n - 1}, 2 \right)$$
   For each month $k \in \{1, \dots, n\}$ with opening principal balance $B_{k-1}$ (where $B_0 = P$):
   $$\text{InterestDue}_k = \text{round}\left(B_{k-1} \times r_m, 2\right)$$
   $$\text{PrincipalDue}_k = \text{EMI} - \text{InterestDue}_k$$
   $$B_k = B_{k-1} - \text{PrincipalDue}_k$$
   *(On the final installment $k = n$, $\text{PrincipalDue}_n = B_{n-1}$ so the closing balance $B_n = 0.00$).*
2. **Actual Reducing Balance on Daily Receipt Collection:**
   Because cooperative members sometimes pay more or less principal than scheduled on a given receipt, monthly interest on reducing-balance loans is calculated against the **actual `principalOutstanding`**:
   $$\text{MonthlyInterestAccrual} = \text{round}\left(\text{principalOutstanding} \times \frac{r_{\text{annual}}}{12 \times 100}, 2\right)$$

#### B. Flat Rate Method (`FLAT_RATE`)
1. **Total Service Charge / Interest:**
   $$\text{TotalServiceCharge} = \text{round}\left( P \times \left(\frac{r_{\text{annual}}}{100}\right) \times \left(\frac{n}{12}\right), 2 \right)$$
2. **Total Payable & Monthly Split:**
   $$\text{TotalPayable} = P + \text{TotalServiceCharge}$$
   $$\text{MonthlyPrincipalDue} = \text{round}\left(\frac{P}{n}, 2\right), \quad \text{MonthlyInterestDue} = \text{round}\left(\frac{\text{TotalServiceCharge}}{n}, 2\right)$$
   *(With final installment adjustment on month $n$ so $\sum \text{PrincipalDue}_k = P$ and $\sum \text{InterestDue}_k = \text{TotalServiceCharge}$).*
3. **Early Settlement Rebate Rule (for Flat Rate Loans):**
   If a member settles a `FLAT_RATE` loan ahead of schedule at month $k < n$, the unearned future service charges for the remaining $(n - k)$ months can be waived/rebated by Manager approval so the member only pays accrued interest up to the settlement month.

### 7.4 Loan Protection Plan Fund — LPPF (`লোন নিরাপত্তা তহবিল` — Code `04`)
1. **Contribution Collection:** Collected at loan disbursement or alongside installments via Receipt Code `04` (credited to `2050 - LPPF Reserve Fund`).
2. **Death / Disability Claim Settlement (`LPPF_CLAIM_SETTLEMENT` Voucher):**
   If an active borrower passes away (`Member.status = 'DECEASED'`), the Manager can execute an LPPF Claim Settlement Voucher which:
   * Debits `2050 - LPPF Reserve Fund`
   * Credits `1040 - Member Loans Receivable` for the remaining `principalOutstanding`
   * Closes the loan (`status = 'CLOSED'`) and immediately releases all Guarantor liens so the deceased member's family and guarantors are relieved of debt.

### 7.5 Asset Lease / Hire Purchase (`ইজারা` / *Ijara*) Mechanics
For asset-backed financing (vehicles, machinery, electronics, shop equipment) where CMCCUL purchases the asset and leases it to a member:
1. **Financial Parameters:**
   * $\text{AssetCost}$: Purchase price paid by CMCCUL to the vendor.
   * $\text{DownPayment}$ (*Bayna*): Upfront security deposit paid by the member.
   * $\text{NetFinancedAmount} = \text{AssetCost} - \text{DownPayment}$.
   * $\text{MarkupProfit}$: Agreed lease rental markup over the tenure.
   * $\text{TotalLeasePayable} = \text{NetFinancedAmount} + \text{MarkupProfit}$.
   * $\text{PeriodicRental} = \text{round}\left(\frac{\text{TotalLeasePayable}}{N_{\text{rentals}}}, 2\right)$ (with final rental adjustment).
2. **Ownership Lifecycle State Machine:**
   * `SAMITI_OWNED`: Legal title/registration remains in CMCCUL's name while `outstandingBalance > 0`.
   * `TRANSFERRED_TO_MEMBER`: Triggered only when `outstandingBalance == 0.00` and buyout/transfer fee is cleared; generates an official Ownership Transfer Certificate (`মালিকানা হস্তান্তর সনদ`).
   * `REPOSSESSED`: Triggered on severe default; asset is seized, valued against `outstandingBalance`, and any residual deficit/surplus is settled against the member's down payment/security deposit.

---

## 8. Collection Scheduling, Holiday Logic, Late Fines & Defaulter Engine

### 8.1 Billing Cycle, Grace Window (1st–10th) & Holiday Shifting
1. **Monthly Due Date & Grace Period:**
   * For all monthly schemes (`MSS`, `CESS`), mandatory Shares, and monthly Loans, the billing window for calendar month $m$ opens on the **$1\text{st}$ of the month** and the grace period ends at the close of business on the **$10\text{th}$ of the month** (`SystemSetting.gracePeriodEndDay = 10`):
     $$\text{GraceWindow}_m = [\text{Day } 1, \text{Day } 10] \text{ of Month } m$$
2. **Holiday & Weekend Shifting Rule (`HolidayCalendar`):**
   * In Bangladesh, Friday (`শুক্রবার`) is the weekly holiday, alongside gazetted public/religious holidays (Eid-ul-Fitr, Eid-ul-Adha, Christmas Day Dec 25, Easter, Independence Day, Victory Day, etc.) stored in `HolidayCalendar`.
   * **Crucial Rule:** If the $10\text{th}$ of month $m$ falls on a Friday or a declared holiday in `HolidayCalendar`, the grace window automatically extends to the **next working day** $d_{\text{eff}} > 10$. The automated penalty job will not penalize payments made on or before $d_{\text{eff}}$.

### 8.2 Automated Late Fee / Penalty Assessment (`11th of Month at 00:05 AM`)
Once the effective grace day ($10\text{th}$ or $d_{\text{eff}}$) has passed, the penalty engine scans all active accounts where the current month's installment remains unpaid (`isPaid == false` and `amountPaid < amountDue`):

1. **MSS & CESS Deposit Late Fine (`Code 09`):**
   * Default rate: $2.00\text{ BDT}$ per $100.00\text{ BDT}$ of overdue monthly installment (`SchemeProductConfig.lateFeePerHundred = 2.00`):
     $$\text{Fine}_{\text{Code 09}} = \text{round}\left( \left(\text{amountDue} - \text{amountPaid}\right) \times \frac{\text{lateFeePerHundred}}{100}, 2 \right)$$
   * Increments `TermDepositAccount.unpaidLateFine` and `TermInstallmentSchedule.fineAssessed`.
2. **Loan Installment Late Fine (`Code 06`):**
   * Calculated as the configured percentage (default $2.00\%$) of the overdue installment amount (or fixed product slab fine):
     $$\text{Fine}_{\text{Code 06}} = \text{round}\left( \left(\text{totalDue} - (\text{principalPaid} + \text{interestPaid})\right) \times 0.02, 2 \right)$$
   * Increments `LoanAccount.unpaidLoanFine` and `LoanRepaymentSchedule.fineAssessed`.
3. **Share Contribution Fine (`Code 05`):**
   * Assesses the configured Share Fine on accounts with missed mandatory monthly share deposits, incrementing `ShareAccount.unpaidShareFine`.
4. **Strict Idempotency Guard (`PenaltyAssessmentLog`):**
   * Every penalty assessment inserts a record with unique composite key:
     $$\text{UniqueKey} = (\text{accountId}, \text{billingYear}, \text{billingMonth}, \text{rowCode})$$
   * If the cron job runs multiple times on the 11th, database uniqueness guarantees a member is **never** fined twice for the same billing month.

### 8.3 Waterfall Allocation Priority for Partial & Multi-Installment Payments
1. **Within a Receipt:** Because CMCCUL's 15-code receipt explicitly separates Fine (`05`, `06`, `09`), Interest (`03`, `14`), LPPF (`04`), and Principal (`02`, `13`) into distinct rows, each code credits its exact sub-ledger bucket.
2. **Quick-Fill & Automated Allocation Priority:** When using `[Quick Fill Due Amounts]` or allocating a lump-sum collection across schedule rows, funds are allocated in strict chronological order (`installmentNo ASC`) and within each installment in the following priority order:
   $$\text{1. Unpaid Fines (`05`/`06`/`09`)} \longrightarrow \text{2. Accrued Interest / Service Charge (`03`/`14`)} \longrightarrow \text{3. Principal (`02`/`08`/`13`)}$$
3. **Partial vs. Advance Installments:**
   * **Partial Payment:** If a member pays $300\text{ BDT}$ toward a $500\text{ BDT}$ installment, `amountPaid` becomes $300.00$, `isPaid` remains `false`, and $200.00\text{ BDT}$ remains due on that schedule row.
   * **Advance / Lumpy Payment:** If a member pays $2,000\text{ BDT}$ covering $4$ monthly installments of $500\text{ BDT}$ each, the engine iterates through the $4$ oldest unpaid `TermInstallmentSchedule` or `LoanRepaymentSchedule` rows (`installmentNo ASC`), marking all $4$ as `isPaid = true` and advancing `paidInstallmentsCount` by $4$.

### 8.4 Automated Defaulter (`খেলাপি`) Engine & Notification Rules
1. **Consecutive Missed Counter (`consecutiveMissedCount`):**
   * Incremented by $+1$ during the monthly penalty scan on the 11th whenever a scheduled monthly installment is missed.
   * Reset to $0$ when the member clears their overdue installment(s) via a Collection Receipt.
2. **Defaulter Threshold ($\ge 3\text{ Months}$):**
   * When `consecutiveMissedCount >= SystemSetting.defaulterMonthsThreshold` (default $3$, configurable to $3$ or $4$), the account `status` automatically transitions to `DEFAULTER` (`খেলাপি`).
3. **Escalation Actions:**
   * **At $3$ Consecutive Missed Months:**
     * Account flagged on Executive Dashboard Defaulter Watchlist.
     * Automated bilingual SMS and Email sent to the Member (`triggerReason = 'DEFAULTER_3_MONTHS'`).
   * **At $4$ Consecutive Missed Months:**
     * Secondary escalation SMS/Email dispatched to both the **Member** and all linked **Guarantors (`LoanGuarantor`)** warning that pledged Share/Savings liens are at risk.
     * Printable official Bengali **Defaulter Notice Letter (`তাগিদ পত্র`)** queued for physical dispatch.

---

## 9. Complete Double-Entry Chart of Accounts (GL Mapping)

Every financial mutation in CMCCUL automatically generates a balanced `JournalEntry` ($\sum \text{Debit} = \sum \text{Credit}$) against this canonical Chart of Accounts:

| GL Code | Account Name (English) | Account Name (Bengali) | Category (`GlCategory`) | Normal Balance |
| :--- | :--- | :--- | :--- | :--- |
| **`1010`** | Cash in Hand (Vault / Teller Cash) | হাতে নগদ (ক্যাশ বহি) | `ASSET` | Debit |
| **`1020`** | Cash at Bank (Operating Bank Accounts) | ব্যাংক জমা (চলতি/সঞ্চয়ী হিসাব) | `ASSET` | Debit |
| **`1030`** | Mobile Financial Services (bKash / Nagad) | মোবাইল ব্যাংকিং হিসাব (বিকাশ/নগদ) | `ASSET` | Debit |
| **`1040`** | Member Loans Receivable (General / MSS / Emergency) | সদস্য ঋণ হিসাব (আদায়যোগ্য আসল) | `ASSET` | Debit |
| **`1045`** | FDR Loans Receivable | স্থায়ী আমানত (এফডিআর) ঋণ হিসাব | `ASSET` | Debit |
| **`1050`** | Asset Lease / Hire Purchase Receivable | ইজারা / এইচপি আসল হিসাব | `ASSET` | Debit |
| **`1060`** | External Bank FDR / Cooperative Investments | বহিঃব্যাংক এফডিআর ও বিনিয়োগ | `ASSET` | Debit |
| **`1070`** | Office Furniture, Computers & Fixed Assets | আসবাবপত্র, কম্পিউটার ও স্থায়ী সম্পদ | `ASSET` | Debit |
| **`2010`** | Member Share Capital | সদস্য শেয়ার মূলধন তহবিল | `EQUITY` | Credit |
| **`2020`** | Member General Savings Liability | সাধারণ সঞ্চয়ী আমানত তহবিল | `LIABILITY` | Credit |
| **`2030`** | Term Deposit Liability (MSS & CESS) | মাসিক ও শিশু শিক্ষা সঞ্চয় তহবিল | `LIABILITY` | Credit |
| **`2040`** | Fixed Deposit (FDR) Liability | স্থায়ী আমানত (এফডিআর) তহবিল | `LIABILITY` | Credit |
| **`2050`** | Loan Protection Plan Fund (LPPF) Reserve | লোন নিরাপত্তা তহবিল (LPPF) | `LIABILITY` | Credit |
| **`2060`** | Cooperative Development Fund | উন্নয়ন তহবিল | `LIABILITY` | Credit |
| **`2070`** | Member Education & Welfare Fund | শিক্ষা ও কল্যাণ তহবিল | `LIABILITY` | Credit |
| **`2080`** | Accrued Interest Payable on Deposits | প্রদেয় আমানত সুদ সঞ্চিতি | `LIABILITY` | Credit |
| **`3010`** | Statutory Reserve Fund (15% of Net Surplus) | সংবিধিবদ্ধ সংরক্ষিত তহবিল (১৫%) | `EQUITY` | Credit |
| **`3020`** | Co-operative Development Fund (3% Statutory) | সমবায় উন্নয়ন তহবিল (৩% সরকারি) | `EQUITY` | Credit |
| **`3030`** | Bad Debt / Loan Loss Reserve Fund | কু-ঋণ ও ঝুঁকি সঞ্চিতি তহবিল | `EQUITY` | Credit |
| **`3040`** | Retained Earnings / Undistributed Surplus | অবণ্টিত নিট উদ্বৃত্ত / সংরক্ষিত আয় | `EQUITY` | Credit |
| **`3050`** | Share Dividend Payable | প্রদেয় শেয়ার লভ্যাংশ তহবিল | `LIABILITY` | Credit |
| **`4010`** | Loan Interest & Service Charge Income (Code `03`) | ঋণের সুদ ও সেবা মূল্য আয় | `REVENUE` | Credit |
| **`4015`** | FDR Loan Interest Income (Code `14`) | স্থায়ী আমানত ঋণের সুদ আয় | `REVENUE` | Credit |
| **`4020`** | Share Fine Income (Code `05`) | শেয়ারের জরিমানা আয় | `REVENUE` | Credit |
| **`4030`** | Loan Late Fee / Fine Income (Code `06`) | ঋণের জরিমানা আয় | `REVENUE` | Credit |
| **`4040`** | Savings & Scheme Late Fee Income (Code `09`) | জমার উপর জরিমানা আয় | `REVENUE` | Credit |
| **`4050`** | Admission & Form Sales Income (Code `10`) | ভর্তি ফি, ভর্তি ফরম ও লোন ফরম বিক্রয় আয় | `REVENUE` | Credit |
| **`4060`** | Passbook & Stationery Fee Income (Code `11`) | পাশ বই ও ফরম বিক্রয় আয় | `REVENUE` | Credit |
| **`4065`** | Duplicate Passbook & ID Card Income (Code `12`) | ডুপ্লিকেট পাশ বই ও আইডি কার্ড আয় | `REVENUE` | Credit |
| **`4070`** | Cheque Book / Processing Fee Income (Code `13`) | চেক বই ও বিবিধ প্রসেসিং ফি আয় | `REVENUE` | Credit |
| **`4080`** | Asset Lease Markup / Rental Income | ইজারা / এইচপি মুনাফা আয় | `REVENUE` | Credit |
| **`4085`** | Bank Interest & Investment Income | ব্যাংক সুদ ও বিনিয়োগ হতে আয় | `REVENUE` | Credit |
| **`4090`** | Miscellaneous Operating Income (Code `15`) | অন্যান্য বিবিধ আয় | `REVENUE` | Credit |
| **`5010`** | General Savings Interest Expense | সাধারণ সঞ্চয়ী সুদ খরচ | `EXPENSE` | Debit |
| **`5020`** | MSS & CESS Interest & Bonus Expense | মাসিক ও শিশু সঞ্চয় প্রকল্প সুদ ও বোনাস খরচ | `EXPENSE` | Debit |
| **`5030`** | FDR Interest Expense | স্থায়ী আমানত (এফডিআর) সুদ খরচ | `EXPENSE` | Debit |
| **`5040`** | Staff Salaries, Allowances & Bonus | কর্মকর্তা ও কর্মচারী বেতন-ভাতা ও বোনাস | `EXPENSE` | Debit |
| **`5050`** | Office Rent, Utilities & Maintenance | অফিস ভাড়া, বিদ্যুৎ, গ্যাস ও রক্ষণাবেক্ষণ খরচ | `EXPENSE` | Debit |
| **`5060`** | Printing, Stationery & Passbook Printing | ছাপা, স্টেশনারি ও পাশবই মুদ্রণ খরচ | `EXPENSE` | Debit |
| **`5070`** | Committee Meeting, Entertainment & AGM Expense | সভা খরচ, আপ্যায়ন ও বার্ষিক সাধারণ সভা (AGM) খরচ | `EXPENSE` | Debit |
| **`5080`** | Audit Fee, Legal & Regulatory Charges | অডিট ফি ও আইনগত খরচ | `EXPENSE` | Debit |
| **`5090`** | Miscellaneous Operating Expenses | বিবিধ অফিস পরিচালনা খরচ | `EXPENSE` | Debit |

### 9.1 Statutory Year-End Surplus Distribution Rules (Bangladesh Co-operative Act)
During the Year-End Financial Closing Wizard (`বার্ষিক সমাপনী হিসাব`), Net Surplus ($\text{Total Revenue} - \text{Total Expense}$) is allocated according to the Bangladesh Co-operative Societies Act, 2001 (Sections 32 & 33):
1. **Statutory Reserve Fund (`3010`):** Minimum $15\%$ of Net Surplus (`সংরক্ষিত তহবিল`).
2. **Co-operative Development Fund (`3020`):** Mandatory $3\%$ of Net Surplus payable to the Department of Cooperatives (`সমবায় উন্নয়ন তহবিল`).
3. **Education, Bad Debt & Dividend Allocation:** Remaining surplus is distributed across Bad Debt Reserve (`3030`), Member Education/Welfare Fund (`2070`), Share Dividend Payable (`3050`), and Retained Earnings (`3040`) as approved by the Managing Committee.