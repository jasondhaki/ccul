# MASTER ENGINEERING & ARCHITECTURE PLAN
## Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL) — Core Banking & Cooperative Management System

> **Target AI Builder Instruction (Claude Code / Opus):**
> This document is the single source of truth for building the complete, production-ready web application for **Christian Mitobayee Co-operative Credit Union Ltd. (খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ)**. Do not use placeholders, mock-only logic, or simplified stubs. Implement every database table, accounting rule, receipt code mapping, interest algorithm, background job, and UI workflow exactly as specified below.

---

## 1. Executive Summary & Organization Profile

### 1.1 Organization Metadata (Pre-seeded in System Settings)
* **Name (English):** Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)
* **Name (Bengali):** খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ
* **Address (English):** 70-D/1, Indira Road (West Rajabazar), Sher-e-Bangla Nagar, Dhaka-1207
* **Address (Bengali):** ৭০-ডি/১, ইন্দিরা রোড (পশ্চিম রাজাবাজার), শেরে-বাংলা নগর, ঢাকা-১২০৭
* **Phone:** `01731402777`
* **Email:** `mitobayee@yahoo.com`
* **Established:** 1991 AD (স্থাপিত: ১৯৯১ খ্রীঃ)
* **Registration No:** `164/2001`, Amended Registration No: `69/2010` (রেজিঃ- ১৬৪/২০০১, সংশোধিত রেজিঃ- ৬৯/২০১০)
* **Base Currency:** Bangladeshi Taka (`BDT` / `৳`), stored as exact decimal values to $2$ decimal places (`Decimal(15, 2)`).

### 1.2 Core Design Philosophy (For Non-Tech-Savvy Accountants)
The primary users of this system are cooperative accountants, tellers, and managers who are accustomed to paper ledgers and physical receipt books. The system **must** adhere to these usability laws:
1. **Zero-Friction Navigation:** A persistent, high-contrast left sidebar with large icons, clear labels, and no hidden nested menus deeper than $1$ level.
2. **Keyboard-First Data Entry (10-Key Numpad Flow):** In the Daily Collection screen, accountants must be able to type a Member Number, press `Enter` to auto-fill member details, press `Tab`/`Enter` or `Down Arrow` to move down the 15 receipt rows, input Taka amounts on the numpad, and press `Ctrl + Enter` (or click a giant green button) to Save & Print.
3. **Paper-Mirror UI:** The Digital Collection Form on screen must visually mirror the physical paper receipt (`রশিদ`) row-for-row (Codes `01` through `14` + `Others`), eliminating cognitive dissonance for staff transitioning from paper to software.
4. **Instant Bilingual Toggle (`EN` / `বাংলা`):** A persistent top-bar toggle switches the entire interface, form labels, number formatting (`1,250.00` vs `১,২৫০.০০`), and auto-generated "Taka in Words" (`টাকা কথায়`) between **English (Default)** and **Bengali (Secondary)** instantaneously without losing form state.
5. **Mistake-Proof Accounting (No Silent Edits):** Accountants cannot accidentally delete a transaction. Mistakes are corrected via a guided "Reverse / Void Receipt" button with mandatory reason logging, keeping the General Ledger 100% balanced.

---

## 2. Recommended Technology Stack & System Architecture

### 2.1 Technology Stack
* **Framework:** Next.js 15+ (App Router, Full-Stack TypeScript)
* **Database:** PostgreSQL 16+ (Strict ACID compliance required for financial transactions)
* **ORM:** Prisma ORM (with Decimal.js integration for exact financial arithmetic)
* **UI & Styling:** Tailwind CSS + Shadcn UI + Lucide Icons + `Noto Sans Bengali` & `Inter` fonts
* **Data Visualization (Dashboard):** Recharts (Responsive Bar, Area, Composed, and Donut charts)
* **Internationalization (i18n):** `next-intl` or custom React Context dictionary with instant client/cookie persistence (`locale = 'en' | 'bn'`)
* **State & Forms:** React Hook Form + Zod (strict client + server validation) + TanStack Query (React Query)
* **Authentication & RBAC:** Auth.js (NextAuth v5) with Credentials Provider, `bcrypt` password hashing, and HTTP-only session cookies
* **Document & Print Generation:** CSS `@media print` dedicated templates for thermal/A5 Receipts and CR80 ID Cards + `@react-pdf/renderer` for downloadable PDFs
* **Background Jobs & Cron:** `node-cron` / BullMQ (for daily penalty checks on the 11th, monthly defaulter alerts, and bi-annual interest accrual in June & December)
* **File Storage:** Local encrypted volume `/uploads` (with S3/Cloudflare R2 adapter) for Member Photos, Signatures, Nominee Photos, and Birth Certificates.

### 2.2 High-Level Architecture Pipeline
```
[Browser Client (EN / BN UI)]
       │
       ├── Keyboard-Driven Collection Terminal (Mirroring Physical Receipt)
       ├── Executive Analytics Dashboard (Daily/Weekly/Monthly/Quarterly/Yearly)
       └── Printable Views (ID Cards, Receipts, Passbooks, Balance Sheets)
       │
       ▼ (HTTPS / Server Actions & REST API Routes + Zod Validation)
[Next.js Application Server]
       │
       ├── Auth & RBAC Middleware (Admin, Manager, Accountant/Teller, Auditor)
       ├── Core Banking Engine ( Prisma.$transaction ACID Boundary )
       │     ├── Receipt Processor (Maps Codes 01-15 -> Sub-Ledgers & GL)
       │     ├── Savings Engine (General Savings 5th-30th Rule, MSS, CESS, FDR)
       │     ├── Loan & Lien Engine (Amortization, Guarantor Share Locking, LPPF)
       │     └── Double-Entry Accounting Engine (Auto Journal Vouchers & Trial Balance)
       ├── Cron / Scheduler Service
       │     ├── 11th of Month: Late Fee / Fine Assessment
       │     ├── Monthly: 3/4 Consecutive Missed Installments -> SMS/Email Alert
       │     └── June 30 & Dec 31: Bi-Annual Interest Calculation & Posting
       │
       ▼
[PostgreSQL 16 Database] + [Automated Daily Encrypted Backups]
```

---

## 3. Bilingual (English / Bengali) & UX Design System

### 3.1 Language Switching Specification
* **Default Language:** English (`en`)
* **Secondary Language:** Bengali (`bn`)
* **Implementation Requirements:**
  1. Store user preference in both `User.preferredLanguage` (DB) and browser cookie `NEXT_LOCALE`.
  2. Provide a prominent header toggle button: `[ EN | বাংলা ]`.
  3. **Bilingual Data Fields:** Member names have explicit columns for both `fullNameEn` and `fullNameBn`. All system labels, receipt line items, chart axes, and report headers dynamically switch via translation dictionaries (`/locales/en.json` and `/locales/bn.json`).
  4. **Numeral & Currency Formatting Utility (`formatCurrency` & `amountToWords`):**
     * In `en` mode: `৳ 12,500.00` -> `"Twelve Thousand Five Hundred Taka Only"`
     * In `bn` mode: `৳ ১২,৫০০.০০` -> `"বারো হাজার পাঁচশত টাকা মাত্র"`
     * **Input Flexibility:** If an accountant types Bengali digits (`১২৫০`) into any numeric input field using a Bengali keyboard (Avro/Bijoy), an input interceptor **must** automatically normalize them to standard ASCII digits (`1250`) before calculation!

### 3.2 Visual & Ergonomic Guidelines for Accountants
* **Typography:** Minimum base font size `16px` (`text-base`), table numbers in `font-mono tabular-nums` so columns of figures align vertically to the decimal point.
* **Color Coding for Financial Clarity:**
  * **Cash Inflow / Collections / Credits:** Emerald Green (`#059669`)
  * **Cash Outflow / Withdrawals / Disbursements:** Rose Red (`#E11D48`)
  * **Loans & Pending Dues:** Amber/Orange (`#D97706`)
  * **System Navigation & Primary Actions:** Royal Navy Blue (`#1E3A8A`)
* **Top Global Action Bar:**
  * **Global Quick Search (`Ctrl + K`):** Search any member instantly by **Member No (`সদস্য নং`)**, **Account No (`হিসাব নং`)**, **Mobile Number**, or **Name**.
  * **Quick Action Buttons:** `+ New Collection Receipt (F2)`, `+ New Payment Voucher (F4)`, `+ Add Member (F8)`.

---

## 4. Deep-Dive Domain Logic & Business Rules (Filling All Gaps)

### 4.1 The 15-Code Daily Collection Receipt Engine (Exact Mapping of Physical Receipt)
The physical collection form (`রশিদ`) is the heart of daily operations. Every receipt has:
* **Header:**
  * `Receipt No` (রশিদ নং): Auto-incrementing sequential number (e.g., starting from `20267` or configurable seed, with manual override option for backlog entry).
  * `Member No` (সদস্য নং): Input box. Typing the Member No immediately fetches and displays the Member's Name (EN/BN), Photo, Signature preview, and all active sub-accounts.
  * `Date` (তারিখ): Defaults to today's date (`YYYY-MM-DD`).
  * `Scroll No` (স্ক্রল নং): Auto-generated sequential daily counter (`1, 2, 3...` resetting each operational day) that links the receipt to the Daily Cash Scroll Book.

* **The 15 Standard Line Items (Codes `01` to `14` + `Others`):**

| Code (EN / BN) | English Label | Bengali Label (from Receipt) | Target Sub-Ledger | General Ledger (GL) Account Credited |
| :--- | :--- | :--- | :--- | :--- |
| **`01` / `০১`** | Share Deposit | শেয়ার জমা | Member Share Account | `2010 - Member Share Capital` (Liability/Equity) |
| **`02` / `০২`** | Loan Repayment (Principal) | ঋণ ফেরত | Active Loan Account | `1040 - Member Loans Receivable` (Asset Reduced) |
| **`03` / `০৩`** | Loan Interest / Service Charge | ঋণের সুদ/সেবা মূল্য | Active Loan Account | `4010 - Loan Interest & Service Charge Income` (Revenue) |
| **`04` / `০৪`** | Loan Protection Plan Fund (LPPF) | লোন নিরাপত্তা তহবিল (LPPF) | Active Loan / LPPF Ledger | `2050 - Loan Protection Plan Fund (LPPF) Reserve` (Liability) |
| **`05` / `০৫`** | Share Fine | শেয়ারের জরিমানা | Member Share Account | `4020 - Share Fine Income` (Revenue) |
| **`06` / `০৬`** | Loan Fine / Late Fee | ঋণের জরিমানা | Active Loan Account | `4030 - Loan Late Fee Income` (Revenue) |
| **`07` / `০৭`** | General Savings Deposit | সঞ্চয় জমা | General Savings Account | `2020 - Member General Savings Liability` (Liability) |
| **`08` / `০৮`** | Child / Monthly Savings Scheme | শিশু/মাসিক সঞ্চয় প্রকল্প | MSS or CESS Account | `2030 - Term Deposit Liability (MSS/CESS)` (Liability) |
| **`09` / `০৯`** | Deposit / Savings Fine | জমার উপর জরিমানা | Savings / MSS / CESS Account | `4040 - Savings Late Fee Income` (Revenue) |
| **`10` / `১০`** | Admission Fee / Admission or Loan Form | ভর্তি ফি/ভর্তি ফরম/লোন ফরম | Member Fee Ledger | `4050 - Admission & Form Sales Income` (Revenue) |
| **`11` / `১১`** | Passbook / Form / Fixed Deposit (FDR) | পাশ বই/ফরম/স্থায়ী আমানত | FDR Account or Fee Ledger | Splits dynamically: FDR -> `2040 - FDR Liability`; Passbook -> `4060 - Passbook Fee Income` |
| **`12` / `১২`** | Duplicate Passbook / ID Card | ডুপ্লিকেট পাশ বই/আইডি কার্ড | Member Fee Ledger | `4065 - Duplicate Passbook & ID Card Income` (Revenue) |
| **`13` / `১৩`** | Dev Fund / Cheque Book / FDR Loan Recovery | উন্নয়ন/চেক বই/স্থায়ী আমানত লোন আদায় | FDR Loan or Dev Fund Ledger | FDR Loan Principal -> `1045 - FDR Loans Receivable`; Dev Fund -> `2060 - Development Fund` |
| **`14` / `১৪`** | Education Fund / FDR Loan Interest Recovery | শিক্ষা তহবিল/স্থায়ী আমানতের সুদ আদায় | FDR Loan or Edu Fund Ledger | FDR Loan Interest -> `4015 - FDR Loan Interest Income`; Edu Fund -> `2070 - Education Fund` |
| **`15` / `--`** | Others (Miscellaneous) | অন্যান্য | Miscellaneous Ledger (with note) | `4090 - Miscellaneous Operating Income` (Revenue) |

* **Dynamic Sub-Account Resolution Rule (Crucial Gap Fix):**
  * When a member is selected on the Collection Form, the leftmost column **"Account No (`হিসাব নং`)"** auto-populates the member's default active account number for each row (e.g., their General Savings A/C for row `07`, their active Loan A/C for rows `02`, `03`, `06`).
  * If a member has **multiple** accounts of the same type (e.g., two Child/Monthly Savings accounts under row `08`, or both an FDR Deposit and Passbook Fee under row `11`), the `হিসাব নং` cell for that row becomes a fast dropdown selector (and supports clicking `[+ Split Row]` to collect for two MSS accounts on the same receipt).
  * Similarly, for compound rows (`10`, `11`, `12`, `13`, `14`), a compact sub-type pill selector defaults to the most common sub-type (e.g., in row `11`, choosing between `FDR Deposit` vs `Passbook/Form Fee`) so the backend routes the exact amount to the right General Ledger head.

---

### 4.2 Module 1: Member Enrollment, Nominees, Share Capital & ID Card
1. **Member Identification & Numbering:**
   * `memberNumber` (সদস্য নং): Unique identifier (e.g., `M-0001` or numeric `1045`, configurable). Supports both manual input (for migrating existing members from paper books) and auto-increment for new members.
   * **Personal Profile Fields:**
     * Full Name in English (`fullNameEn`) & Bengali (`fullNameBn`)
     * Father's / Husband's Name (`fatherOrHusbandName`)
     * Mother's Name (`motherName`)
     * Date of Birth (`dateOfBirth`) & Auto-calculated Age
     * Gender (`MALE`, `FEMALE`, `OTHER`)
     * Nationality (Default: `Bangladeshi` / `বাংলাদেশী`)
     * Place of Birth (`birthPlace`)
     * National ID (NID) / Birth Registration Number (`nidOrBirthCertNo`)
     * Religion (Default: `Christianity` / `খ্রীষ্টধর্ম`)
     * **Church / Parish (`churchName` / মণ্ডলী):** Dropdown + free text (e.g., Tejgaon Catholic Church, West Rajabazar Baptist Church, St. Andrew's Church, etc.)
     * Profession (`profession`) & Workplace Address (`workplaceAddress`)
     * Present Address (`presentAddress`) & Permanent Address (`permanentAddress`)
     * Mobile Number (`mobileNumber` - validated for BD format `01XXXXXXXXX`) & Secondary Phone / Email.
2. **Biometrics / Media & Nominees:**
   * **Member Photo:** Webcam capture directly in browser OR image upload (auto-cropped to passport aspect ratio $3.5 \text{ cm} \times 4.5 \text{ cm}$).
   * **Specimen Signature (`নমুনা স্বাক্ষর`):** Image upload or digital signature pad canvas.Displayed prominently in a popup whenever a teller processes a cash **withdrawal** for verification!
   * **Nominees (`নমিনী`):** Up to $3$ nominees per member (and overridable per specific Deposit Account).
     * Fields per nominee: Full Name, Relationship, Address, Phone/NID, Photo, and **Share Percentage (`sharePercentage`)**.
     * **Validation Rule:** The sum of `sharePercentage` across all nominees for a member/account must equal $100\%$:
       $$\sum_{i=1}^{n} \text{sharePercentage}_i = 100\% \quad \text{where } 1 \le n \le 3$$
3. **Automatic Default Accounts on Enrollment:**
   * Upon approving a new member, the system automatically creates:
     1. **Share Capital Account (`শেয়ার হিসাব`):** Tracks mandatory and voluntary shares (e.g., Face value $100\text{ BDT}$ per share). If a member fails to deposit their required monthly share contribution, a Share Fine (Code `05`) applies.
     2. **General Savings Account (`সাধারণ সঞ্চয়ী হিসাব`):** Requires a minimum initial deposit of $20\text{ BDT}$.
4. **Automated Printable ID Card Generator:**
   * Standard CR80 size ($85.6\text{ mm} \times 54\text{ mm}$), front and back view.
   * **Front:** CMCCUL Logo, Organization Name (EN/BN), Member Photo, Name, Member No, Account No, Church Name, Blood Group, Issue Date, Member Specimen Signature, and President/Secretary Authorized Signature.
   * **Back:** Address, Emergency Contact, QR Code (scanning opens the member's profile in the system), and return-if-found notice with CMCCUL Indira Road address and phone (`01731402777`).

---

### 4.3 Module 2: Savings & Deposit Schemes (Exact Mathematical Algorithms)

#### A. General Savings Account (`সাধারণ সঞ্চয়ী হিসাব` — Receipt Code `07`)
* **Minimum Opening Deposit:** $20.00\text{ BDT}$.
* **Bangladesh Bank & Society Interest Rule (5th to Last Day of Month Minimum Balance):**
  * For any calendar month $m \in \{1, 2, \dots, 12\}$, let $D_m$ be the set of all days from the $5\text{th}$ day of month $m$ to the last calendar day $T_m$ of month $m$:
    $$D_m = \{5, 6, 7, \dots, T_m\}$$
  * Let $B(d)$ be the closing end-of-day balance of the member's General Savings Account on day $d$.
  * The **Monthly Qualifying Minimum Balance** $M_m$ for month $m$ is:
    $$M_m = \min_{d \in D_m} B(d)$$
    *(Note: Any deposit made after the 5th of the month does not increase $M_m$ for that month, whereas any withdrawal between the 5th and the end of the month immediately reduces $M_m$ to the lowest balance reached).*
  * **Bi-Annual Simple Interest Calculation (Posted on June 30 and December 31):**
    Let $r_{\text{annual}}$ be the configured annual simple interest rate (e.g., $6\%$ or $0.06$, configurable in System Settings).
    * **First Half-Year (January to June, posted June 30):**
      $$I_{\text{Jun}} = \sum_{m=1}^{6} \left( M_m \times \frac{r_{\text{annual}}}{12} \right)$$
    * **Second Half-Year (July to December, posted December 31):**
      $$I_{\text{Dec}} = \sum_{m=7}^{12} \left( M_m \times \frac{r_{\text{annual}}}{12} \right)$$
  * The system runs a scheduled calculation job on June 30 and December 31, previews the interest batch sheet for the Manager/Accountant to review, and upon approval, credits each member's General Savings Account and posts a single compound journal entry:
    * **Debit:** `5010 - Savings Interest Expense`
    * **Credit:** `2020 - Member General Savings Liability`

#### B. Monthly Savings Scheme (`মাসিক সঞ্চয় প্রকল্প - MSS/DPS` — Receipt Code `08`)
* **Supported Tenures:** $5\text{ Years}$ ($60\text{ monthly installments}$) and $10\text{ Years}$ ($120\text{ monthly installments}$).
* **Supported Installment Tiers:** $200, 500, 1000, 2000, 5000\text{ BDT}$ (plus custom admin-defined tiers).
* **Maturity & Compound Interest + Bonus Calculation:**
  * Supports two calculation modes (configurable per scheme product in Admin Settings so existing cooperative rate charts match to the exact Taka):
    1. **Exact Formula Mode (Monthly Compounding + Maturity Bonus):**
       $$A = P \times \frac{\left(1 + \frac{r}{12}\right)^N - 1}{\frac{r}{12}} \times \left(1 + \frac{r}{12}\right) + B_{\text{bonus}}$$
       where $P$ is the monthly installment, $r$ is the annual compound interest rate, $N \in \{60, 120\}$ is the total number of months, and $B_{\text{bonus}}$ is the special mega-period completion bonus.
    2. **Lookup Table / Slab Mode:** Admin can input the exact guaranteed maturity payout amount from CMCCUL's official printed bylaw table for each $(P, N)$ pair (e.g., $500\text{ BDT} \times 60\text{ months} = 30,000\text{ BDT}$ principal + fixed compound interest + bonus).
* **Premature Encashment Rule:** If closed before maturity:
  * $< 1\text{ year}$: Principal only ($0\%$ interest).
  * $\ge 1\text{ year}$ but $< \text{maturity}$: Recalculated at standard General Savings simple interest rate, deducting any unrecovered fines.

#### C. Child Education Savings Scheme (`শিশু শিক্ষা সঞ্চয়ী প্রকল্প - CESS` — Receipt Code `08`)
* **Eligibility & Strict Age Validation:**
  * Child's age at enrollment must be between $1\text{ day}$ and $12\text{ years}$:
    $$1\text{ day} \le \left(\text{EnrollmentDate} - \text{ChildDOB}\right) \le 12\text{ years}$$
  * If $\text{Age} > 12\text{ years}$, the system blocks enrollment with a clear validation message in EN/BN.
* **Mandatory Document Upload:** Digital upload of **Birth Registration Certificate (`জন্মনিবন্ধন সনদ`)** or **School Admission Proof (`স্কুলের ভর্তির প্রমাণপত্র`)**, linked to the account record.
* **Supported Tenures:** $14\text{ Years}$ ($168\text{ installments}$) and $21\text{ Years}$ ($252\text{ installments}$).
* **Guardian Linkage:** Linked to a parent/guardian Member ID who makes the monthly deposits.

#### D. Fixed Deposit Receipt (`এফডিআর / স্থায়ী আমানত - FDR` — Receipt Codes `11`, `13`, `14`)
* **Deposit Entry:** Collected via Receipt Code `11` (`পাশ বই/ফরম/স্থায়ী আমানত` -> Sub-type `FDR Deposit`).
* **Parameters:** Principal Amount ($P_{\text{FDR}}$), Tenure ($1, 2, 3, 5, 10\text{ years}$), Interest/Dividend Rate ($r_{\text{FDR}}$), Payout Frequency (`MONTHLY`, `QUARTERLY`, `YEARLY`, or `AT_MATURITY`), Auto-Renewal flag.
* **FDR Certificate Generation:** Printable official FDR Certificate with certificate number, maturity date, and maturity value.
* **Loan Against FDR (`স্থায়ী আমানত লোন` — Receipt Codes `13` & `14`):**
  * Members can take an instant loan up to $80\%$–$90\%$ (configurable) of their active FDR principal without breaking the FDR.
  * When an FDR Loan is active, the underlying FDR is marked `LIEN_LOCKED` (cannot be encashed until the FDR Loan is settled).
  * Repayment of FDR Loan Principal is recorded under Receipt Code `13` (`স্থায়ী আমানত লোন আদায়`), and FDR Loan Interest is recorded under Receipt Code `14` (`স্থায়ী আমানতের সুদ আদায়`).

---

### 4.4 Module 3: Loan Management, Guarantor Lien Locking & Auto Defaulter Engine

1. **Loan Products & Eligibility Engine:**
   * **General / Standard Cooperative Loan (`সাধারণ ঋণ`):**
     * Interest Rate: Configurable (e.g., $12\%$ or $13\%$ per annum).
     * Eligibility Check: Member must hold required Share ratio (e.g., $10\%$ of loan amount in Shares) and meet minimum membership duration.
   * **Scheme-Backed Loan (Against MSS / CESS):**
     * Automated check: Member's Monthly Savings Scheme must have completed at least $3\text{ years}$ ($36\text{ paid installments}$), allowing a loan up to a configurable percentage (e.g., $75\%$–$80\%$) of accumulated deposit.
   * **FDR-Backed Loan (`স্থায়ী আমানত ঋণ`):** Up to $80\%$–$90\%$ of FDR value.

2. **Guarantor Management & Lien Locking (`জামিনদার ও জামানত লক`):**
   * Every General Loan requires $1$ or more Guarantors (`জামিনদার`).
   * A Guarantor can be an existing CMCCUL Member who pledges a specific amount of their own **Shares** or **Savings** as surety:
     $$\sum_{g=1}^{k} \text{PledgedAmount}_g + \text{BorrowerOwnPledgedFunds} \ge \text{LoanPrincipal}$$
   * **Crucial Protection Rule:** While the loan is active, the system places an automated `lienLockedAmount` on each guarantor's Share/Savings account. If a guarantor attempts to withdraw money, the system enforces:
     $$\text{MaxWithdrawable} = \text{CurrentBalance} - \text{LienLockedAmount}$$
   * As the borrower repays principal (Code `02`), the lien can be proportionally or fully released upon loan closure.

3. **Loan Protection Plan Fund (`LPPF` — Receipt Code `04`):**
   * At loan disbursement or during installment collection, the member contributes to the LPPF (`লোন নিরাপত্তা তহবিল`) via Receipt Code `04`.
   * This fund acts as cooperative mutual insurance (if a borrower passes away, the outstanding loan can be written off against the `2050 - LPPF Reserve` account via a special LPPF Settlement workflow).

4. **Amortization & Repayment Allocation Order:**
   * Supports both **Reducing Balance (Declining Principal)** and **Flat/Equal Installment** schedules.
   * When a member pays via the Daily Collection Receipt:
     * Code `06` reduces `Loan Fine Receivable`
     * Code `03` pays `Accrued Loan Interest / Service Charge`
     * Code `02` reduces `Loan Principal Balance`

5. **Automated Late Fees / Fines (`জরিমানা` — Receipt Codes `05`, `06`, `09`):**
   * **Grace Period:** The $1\text{st}$ to the $10\text{th}$ of every calendar month:
     $$\text{GraceWindow} = \text{Days } 1 \text{ through } 10 \text{ of Month } m$$
   * **Automated Assessment on the 11th:** At `00:05 AM` on the $11\text{th}$ of every month (or next working day if the $10\text{th}$ was a declared holiday in the System Holiday Calendar), the background worker scans all active accounts:
     * **Missed Loan Installment:** Applies Loan Fine (Code `06` — e.g., configurable fixed fine or $2\%$ of overdue installment).
     * **Missed Monthly/Child Savings Installment:** Applies Deposit Fine (Code `09` — e.g., $2\text{ BDT}$ per $100\text{ BDT}$ of installment).
     * **Missed Mandatory Share Contribution:** Applies Share Fine (Code `05`).
   * **Idempotency Guard:** Each penalty assessment logs a unique key `(accountId, billingYear, billingMonth, penaltyType)` in the `PenaltyAssessmentLog` table so fines are **never** charged twice for the same month.

6. **Automated Defaulter Detection & SMS/Email Alert Engine:**
   * **Rule:** If any Loan Account or Monthly/Child Savings Account has $C \ge 3$ consecutive missed monthly installments (configurable threshold: $3$ or $4$ months), the system transitions the account status to `DEFAULTER` (`খেলাপি`).
   * **Automated Actions:**
     1. Adds the member to the Dashboard "Defaulter Watchlist" widget.
     2. Dispatches an automated bilingual SMS (via BD Bulk SMS Gateway API such as SSL Wireless, GreenWeb, or MimSMS) and Email (via SMTP/Resend) to the member (and optionally to their Guarantors at $4$ months overdue).
     3. Generates a printable **Official Defaulter Notice Letter (`তাগিদ পত্র`)** in Bengali with CMCCUL letterhead for physical mailing.

---

### 4.5 Module 4: Double-Entry Accounting, Daily Scroll & Financial Statements

Accountants should **not** have to manually write complex debit/credit journal entries for routine member deposits or withdrawals. The system uses an **Automated Double-Entry Engine** behind the scenes while also giving senior accountants a manual Voucher screen for office expenses.

1. **Daily Cash Scroll (`দৈনিক স্ক্রল বহি`) & Bank Reconciliation:**
   * Every Collection Receipt (`রশিদ`) gets a `Scroll No` (`স্ক্রল নং`) and records whether it was paid in `CASH`, `BANK_DEPOSIT`, `CHEQUE`, or `MFS (bKash/Nagad)`.
   * At the end of the day, the accountant opens the **Daily Scroll Summary Screen**, which displays a matrix where rows are the day's receipts and columns are Codes `01` through `15`, summing to the exact daily total per code and grand total cash in hand.
2. **Payment / Disbursement Vouchers (`খরচ ও প্রদান ভাউচার`):**
   * Mirrors the simplicity of the collection receipt for **Cash Outflows**:
     * Savings Withdrawal (`সঞ্চয় উত্তোলন`)
     * MSS / CESS / FDR Maturity Encashment (`মেয়াদান্তে পরিশোধ`)
     * Loan Disbursement (`ঋণ বিতরণ`)
     * Share Refund (`শেয়ার ফেরত`)
     * Office Operating Expenses (`অফিস খরচ` — Salary, Rent, Electricity, Entertainment, Printing, AGM Expense)
     * Bank Deposit / Contra Entry (`ব্যাংকে জমা / ব্যাংক হতে উত্তোলন`)
3. **Automated Financial Reports (Monthly & Year-End):**
   * **Cash Book (`ক্যাশ বহি`):** Opening Cash Balance + Daily Receipts (by Code) - Daily Payments = Closing Cash Balance.
   * **Bank Ledger (`ব্যাংক লেজার`):** Tracks every bank account of CMCCUL separately.
   * **Receipt & Payment Account (`প্রাপ্তি ও প্রদান হিসাব`):** Monthly/Annual summary of all cash inflows and outflows.
   * **Income & Expenditure Statement (`আয়-ব্যয় হিসাব` / Profit & Loss):**
     $$\text{Net Surplus (নিট উদ্বৃত্ত)} = \sum \text{Revenues (Codes 03, 05, 06, 09, 10, 12, Bank Interest)} - \sum \text{Expenses (Savings Interest, Salaries, Admin Costs)}$$
   * **Trial Balance (`রেওয়ামিল`) & Balance Sheet (`উদ্বৃত্তপত্র`):**
     $$\text{Total Assets (Cash + Bank + Loans Receivable + Fixed Assets)} = \text{Total Liabilities (Savings + MSS + CESS + FDR + Funds) + Equity (Share Capital + Reserves + Net Surplus)}$$
   * **Year-End Financial Closing Wizard (`বার্ষিক সমাপনী হিসাব`):**
     * Executed on June 30 (Bangladesh Fiscal Year) or December 31 (Calendar Year, configurable).
     * Automatically posts all accrued interest, transfers Net Surplus to `Retained Earnings / Reserve Fund / Dividend Payable`, locks the closed fiscal year against backdated edits, and rolls opening balances into the new fiscal year.

---

## 5. Complete Production Database Schema (Prisma ORM)

Save the following schema in `prisma/schema.prisma`. Every decimal uses `@db.Decimal(15, 2)` to prevent floating-point rounding errors.

```prisma
// prisma/schema.prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ==========================================
// 1. AUTHENTICATION, RBAC & SYSTEM SETTINGS
// ==========================================

enum Role {
  SUPER_ADMIN
  MANAGER
  ACCOUNTANT
  TELLER
  AUDITOR
}

enum Language {
  en
  bn
}

model User {
  id                String     @id @default(cuid())
  username          String     @unique
  email             String?    @unique
  passwordHash      String
  fullNameEn        String
  fullNameBn        String?
  phone             String?
  role              Role       @default(ACCOUNTANT)
  preferredLanguage Language   @default(en)
  signatureUrl      String?
  isActive          Boolean    @default(true)
  lastLoginAt       DateTime?
  createdAt         DateTime   @default(now())
  updatedAt         DateTime   @updatedAt

  collectedReceipts CollectionReceipt[] @relation("ReceiptCollector")
  paymentVouchers   PaymentVoucher[]    @relation("VoucherPreparer")
  journalEntries    JournalEntry[]      @relation("JournalCreator")
  auditLogs         AuditLog[]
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
  generalSavingsAnnualRate     Decimal  @default(6.00) @db.Decimal(5, 2) // 6.00%
  shareUnitValue               Decimal  @default(100.00) @db.Decimal(15, 2)
  gracePeriodEndDay            Int      @default(10) // 1st to 10th of month
  defaulterMonthsThreshold     Int      @default(3)  // 3 consecutive months
  nextReceiptNumber            Int      @default(20268)
  smsNotificationsEnabled      Boolean  @default(true)
  emailNotificationsEnabled    Boolean  @default(true)
  updatedAt                    DateTime @updatedAt
}

model HolidayCalendar {
  id          String   @id @default(cuid())
  holidayDate DateTime @unique @db.Date
  titleEn     String
  titleBn     String
  createdAt   DateTime @default(now())
}

// ==========================================
// 2. MEMBER ENROLLMENT, NOMINEES & SHARES
// ==========================================

enum MemberStatus {
  ACTIVE
  INACTIVE
  SUSPENDED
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
  memberNumber        String       @unique // সদস্য নং (e.g. "1024" or "M-1024")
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
  churchName          String       // মণ্ডলী (Church / Parish)
  profession          String?
  workplaceAddress    String?
  presentAddress      String
  permanentAddress    String
  mobileNumber        String       // Indexed for fast search & SMS
  secondaryPhone      String?
  email               String?
  nidOrBirthCertNo    String?
  bloodGroup          String?
  photoUrl            String?
  signatureUrl        String?      // ডিজিটাল বা স্ক্যান করা নমুনা স্বাক্ষর
  admissionDate       DateTime     @default(now()) @db.Date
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
  guaranteesGiven     LoanGuarantor[]      @relation("GuarantorMember")
  receipts            CollectionReceipt[]
  paymentVouchers     PaymentVoucher[]
  notifications       NotificationLog[]

  @@index([memberNumber])
  @@index([mobileNumber])
  @@index([fullNameEn])
  @@index([fullNameBn])
}

model Nominee {
  id              String   @id @default(cuid())
  memberId        String
  member          Member   @relation(fields: [memberId], references: [id], onDelete: Cascade)
  fullName        String
  relationship    String
  address         String
  phone           String?
  nidOrBirthCert  String?
  photoUrl        String?
  sharePercentage Decimal  @db.Decimal(5, 2) // Must sum to 100.00 across up to 3 nominees
  createdAt       DateTime @default(now())
}

model ShareAccount {
  id                  String   @id @default(cuid())
  memberId            String   @unique
  member              Member   @relation(fields: [memberId], references: [id], onDelete: Cascade)
  accountNumber       String   @unique // হিসাব নং for Share
  totalShares         Int      @default(0)
  totalBalance        Decimal  @default(0.00) @db.Decimal(15, 2)
  lienLockedAmount    Decimal  @default(0.00) @db.Decimal(15, 2) // Locked against loans/guarantees
  unpaidShareFine     Decimal  @default(0.00) @db.Decimal(15, 2) // Code 05 fine balance
  lastDepositDate     DateTime? @db.Date
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
}

// ==========================================
// 3. SAVINGS, MSS, CHILD EDUCATION & FDR
// ==========================================

enum AccountStatus {
  ACTIVE
  DORMANT
  DEFAULTER
  MATURED
  LIEN_LOCKED
  CLOSED
}

// 3A. General Savings Account (সাধারণ সঞ্চয়ী হিসাব - Code 07)
model SavingsAccount {
  id                  String        @id @default(cuid())
  memberId            String
  member              Member        @relation(fields: [memberId], references: [id])
  accountNumber       String        @unique // হিসাব নং
  currentBalance      Decimal       @default(0.00) @db.Decimal(15, 2)
  lienLockedAmount    Decimal       @default(0.00) @db.Decimal(15, 2)
  unpaidDepositFine   Decimal       @default(0.00) @db.Decimal(15, 2) // Code 09
  interestRate        Decimal       @default(6.00) @db.Decimal(5, 2)
  status              AccountStatus @default(ACTIVE)
  openedDate          DateTime      @default(now()) @db.Date
  closedDate          DateTime?     @db.Date
  createdAt           DateTime      @default(now())
  updatedAt           DateTime      @updatedAt

  dailyBalanceSnapshots SavingsDailyBalance[]
  interestPostings      SavingsInterestPosting[]
}

// Tracks daily closing balance to accurately compute the 5th-to-End-of-Month Minimum Balance
model SavingsDailyBalance {
  id               String         @id @default(cuid())
  savingsAccountId String
  savingsAccount   SavingsAccount @relation(fields: [savingsAccountId], references: [id], onDelete: Cascade)
  balanceDate      DateTime       @db.Date
  closingBalance   Decimal        @db.Decimal(15, 2)

  @@unique([savingsAccountId, balanceDate])
}

model SavingsInterestPosting {
  id               String         @id @default(cuid())
  savingsAccountId String
  savingsAccount   SavingsAccount @relation(fields: [savingsAccountId], references: [id])
  fiscalYear       Int
  halfYearPeriod   String         // "JAN_JUN" or "JUL_DEC"
  qualifyingMonths Json           // Stores { "1": 5000, "2": 5200, ... } min balances from 5th-end
  interestAmount   Decimal        @db.Decimal(15, 2)
  postedAt         DateTime       @default(now())
  journalEntryId   String?

  @@unique([savingsAccountId, fiscalYear, halfYearPeriod])
}

// 3B. Monthly Savings Scheme (MSS) & Child Education Savings Scheme (CESS) (Code 08)
enum TermSchemeType {
  MONTHLY_SAVINGS_SCHEME       // মাসিক সঞ্চয় প্রকল্প (5 or 10 Years)
  CHILD_EDUCATION_SAVINGS      // শিশু শিক্ষা সঞ্চয়ী প্রকল্প (14 or 21 Years)
}

model SchemeProductConfig {
  id                   String         @id @default(cuid())
  nameEn               String
  nameBn               String
  schemeType           TermSchemeType
  tenureYears          Int            // 5, 10, 14, 21
  totalInstallments    Int            // 60, 120, 168, 252
  monthlyInstallment   Decimal        @db.Decimal(15, 2) // 200, 500, 1000, 5000, etc.
  annualInterestRate   Decimal        @db.Decimal(5, 2)
  maturityBonusAmount  Decimal        @default(0.00) @db.Decimal(15, 2)
  guaranteedMaturityAmt Decimal       @db.Decimal(15, 2)
  lateFeePerHundred    Decimal        @default(2.00) @db.Decimal(5, 2)
  isActive             Boolean        @default(true)
}

model TermDepositAccount {
  id                     String         @id @default(cuid())
  memberId               String
  member                 Member         @relation(fields: [memberId], references: [id])
  accountNumber          String         @unique // হিসাব নং
  schemeType             TermSchemeType
  tenureYears            Int            // 5, 10 (MSS) or 14, 21 (CESS)
  monthlyInstallment     Decimal        @db.Decimal(15, 2)
  totalInstallments      Int
  paidInstallmentsCount  Int            @default(0)
  consecutiveMissedCount Int            @default(0) // Triggers defaulter at 3 or 4
  principalDeposited     Decimal        @default(0.00) @db.Decimal(15, 2)
  accruedInterest        Decimal        @default(0.00) @db.Decimal(15, 2)
  bonusAmount            Decimal        @default(0.00) @db.Decimal(15, 2)
  expectedMaturityAmount Decimal        @db.Decimal(15, 2)
  unpaidLateFine         Decimal        @default(0.00) @db.Decimal(15, 2) // Code 09
  lienLockedAmount       Decimal        @default(0.00) @db.Decimal(15, 2)

  // Child Education Specific Fields (Required when schemeType == CHILD_EDUCATION_SAVINGS)
  childFullName          String?
  childDateOfBirth       DateTime?      @db.Date
  childAgeAtEnrollment   String?        // Validated: 1 day to 12 years
  birthCertOrSchoolDocUrl String?       // জন্মনিবন্ধন বা স্কুলের ভর্তির প্রমাণপত্র

  startDate              DateTime       @db.Date
  maturityDate           DateTime       @db.Date
  status                 AccountStatus  @default(ACTIVE)
  createdAt              DateTime       @default(now())
  updatedAt              DateTime       @updatedAt

  installmentSchedule    TermInstallmentSchedule[]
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
  isPaid               Boolean            @default(false)
  paidDate             DateTime?          @db.Date

  @@unique([termDepositAccountId, installmentNo])
}

// 3C. Fixed Deposit Receipt (FDR - এফডিআর / স্থায়ী আমানত - Codes 11, 13, 14)
enum FdrPayoutMode {
  AT_MATURITY
  MONTHLY
  QUARTERLY
  YEARLY
}

model FdrAccount {
  id                  String        @id @default(cuid())
  memberId            String
  member              Member        @relation(fields: [memberId], references: [id])
  accountNumber       String        @unique // হিসাব নং / FDR Certificate No
  principalAmount     Decimal       @db.Decimal(15, 2)
  tenureMonths        Int           // 12, 24, 36, 60, 120
  interestRate        Decimal       @db.Decimal(5, 2)
  payoutMode          FdrPayoutMode @default(AT_MATURITY)
  accruedInterest     Decimal       @default(0.00) @db.Decimal(15, 2)
  interestPaidOut     Decimal       @default(0.00) @db.Decimal(15, 2)
  maturityAmount      Decimal       @db.Decimal(15, 2)
  lienLockedForLoan   Boolean       @default(false)
  startDate           DateTime      @db.Date
  maturityDate        DateTime      @db.Date
  autoRenew           Boolean       @default(false)
  status              AccountStatus @default(ACTIVE)
  createdAt           DateTime      @default(now())
  updatedAt           DateTime      @updatedAt

  fdrLoans            LoanAccount[] @relation("BackedByFdr")
}

// ==========================================
// 4. LOAN MANAGEMENT, GUARANTORS & ALERTS
// ==========================================

enum LoanType {
  GENERAL_LOAN          // সাধারণ ঋণ (Codes 02, 03, 06)
  MSS_BACKED_LOAN       // মাসিক সঞ্চয়ের বিপরীতে ঋণ (After 3 years completion)
  FDR_BACKED_LOAN       // স্থায়ী আমানত লোন (Codes 13 & 14)
  EMERGENCY_LOAN        // জরুরি ঋণ
}

enum InterestMethod {
  REDUCING_BALANCE
  FLAT_RATE
}

model LoanAccount {
  id                     String         @id @default(cuid())
  memberId               String
  member                 Member         @relation(fields: [memberId], references: [id])
  accountNumber          String         @unique // হিসাব নং
  loanType               LoanType       @default(GENERAL_LOAN)
  backedByFdrId          String?
  backedByFdr            FdrAccount?    @relation("BackedByFdr", fields: [backedByFdrId], references: [id])
  backedByTermDepositId  String?

  principalDisbursed     Decimal        @db.Decimal(15, 2)
  principalPaid          Decimal        @default(0.00) @db.Decimal(15, 2)
  principalOutstanding   Decimal        @db.Decimal(15, 2)

  interestRate           Decimal        @db.Decimal(5, 2) // e.g., 12.00% or 13.00%
  interestMethod         InterestMethod @default(REDUCING_BALANCE)
  accruedInterest        Decimal        @default(0.00) @db.Decimal(15, 2)
  interestPaid           Decimal        @default(0.00) @db.Decimal(15, 2)

  unpaidLoanFine         Decimal        @default(0.00) @db.Decimal(15, 2) // Code 06
  finePaid               Decimal        @default(0.00) @db.Decimal(15, 2)
  lppfContributionPaid   Decimal        @default(0.00) @db.Decimal(15, 2) // Code 04

  tenureMonths           Int
  monthlyInstallmentAmt  Decimal        @db.Decimal(15, 2)
  paidInstallmentsCount  Int            @default(0)
  consecutiveMissedCount Int            @default(0) // Auto defaulter alert at 3 or 4

  disbursementDate       DateTime       @db.Date
  maturityDate           DateTime       @db.Date
  status                 AccountStatus  @default(ACTIVE)
  purpose                String?
  approvedBy             String?
  createdAt              DateTime       @default(now())
  updatedAt              DateTime       @updatedAt

  guarantors             LoanGuarantor[]
  repaymentSchedule      LoanRepaymentSchedule[]
}

model LoanGuarantor {
  id                  String      @id @default(cuid())
  loanAccountId       String
  loanAccount         LoanAccount @relation(fields: [loanAccountId], references: [id], onDelete: Cascade)
  guarantorMemberId   String?     // Linked if guarantor is a CMCCUL member
  guarantorMember     Member?     @relation("GuarantorMember", fields: [guarantorMemberId], references: [id])
  guarantorName       String
  guarantorPhone      String
  relationship        String?
  pledgedShareAmount  Decimal     @default(0.00) @db.Decimal(15, 2)
  pledgedSavingsAmt   Decimal     @default(0.00) @db.Decimal(15, 2)
  isLienActive        Boolean     @default(true)
  signatureUrl        String?
  createdAt           DateTime    @default(now())
}

model LoanRepaymentSchedule {
  id               String      @id @default(cuid())
  loanAccountId    String
  loanAccount      LoanAccount @relation(fields: [loanAccountId], references: [id], onDelete: Cascade)
  installmentNo    Int
  billingYear      Int
  billingMonth     Int
  dueDate          DateTime    @db.Date // 10th of the month
  principalDue     Decimal     @db.Decimal(15, 2)
  interestDue      Decimal     @db.Decimal(15, 2)
  totalDue         Decimal     @db.Decimal(15, 2)
  principalPaid    Decimal     @default(0.00) @db.Decimal(15, 2)
  interestPaid     Decimal     @default(0.00) @db.Decimal(15, 2)
  fineAssessed     Decimal     @default(0.00) @db.Decimal(15, 2)
  finePaid         Decimal     @default(0.00) @db.Decimal(15, 2)
  isPaid           Boolean     @default(false)
  paidDate         DateTime?   @db.Date

  @@unique([loanAccountId, installmentNo])
}

// ==========================================
// 5. DAILY COLLECTION RECEIPTS (রশিদ) & VOUCHERS
// ==========================================

enum PaymentMode {
  CASH
  BANK_TRANSFER
  CHEQUE
  MFS_BKASH_NAGAD
}

enum ReceiptStatus {
  POSTED
  REVERSED
}

model CollectionReceipt {
  id              String              @id @default(cuid())
  receiptNumber   String              @unique // রশিদ নং (e.g., "20267")
  scrollNumber    Int                 // স্ক্রল নং (Sequential per day)
  receiptDate     DateTime            @db.Date // তারিখ
  memberId        String
  member          Member              @relation(fields: [memberId], references: [id])
  totalAmount     Decimal             @db.Decimal(15, 2) // মোট টাকা
  amountInWordsEn String              // Taka in Words (EN)
  amountInWordsBn String              // টাকা (কথায়) (BN)
  paymentMode     PaymentMode         @default(CASH)
  bankReference   String?
  collectorId     String
  collector       User                @relation("ReceiptCollector", fields: [collectorId], references: [id])
  status          ReceiptStatus       @default(POSTED)
  reversedReason  String?
  reversedAt      DateTime?
  journalEntryId  String?             @unique
  remarks         String?
  createdAt       DateTime            @default(now())

  lineItems       ReceiptLineItem[]

  @@index([receiptDate])
  @@index([memberId])
  @@index([receiptNumber])
}

model ReceiptLineItem {
  id                  String            @id @default(cuid())
  receiptId           String
  receipt             CollectionReceipt @relation(fields: [receiptId], references: [id], onDelete: Cascade)
  rowCode             String            // "01" through "15"
  subTypeKey          String?           // Disambiguates compound rows (e.g., "FDR_DEPOSIT" vs "PASSBOOK_FEE" in code 11)
  accountNumber       String?           // হিসাব নং displayed on left column of receipt
  targetSubAccountId  String?           // UUID of specific Share/Savings/Loan/MSS/FDR record updated
  descriptionEn       String
  descriptionBn       String
  amount              Decimal           @db.Decimal(15, 2) // টাকা
  glAccountCode       String            // Mapped Chart of Accounts code
}

enum VoucherType {
  SAVINGS_WITHDRAWAL
  TERM_MATURITY_PAYOUT
  FDR_ENCASHMENT
  LOAN_DISBURSEMENT
  SHARE_REFUND
  LPPF_CLAIM_SETTLEMENT
  OFFICE_EXPENSE
  BANK_CONTRA
}

model PaymentVoucher {
  id              String        @id @default(cuid())
  voucherNumber   String        @unique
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
  status          ReceiptStatus @default(POSTED)
  journalEntryId  String?       @unique
  createdAt       DateTime      @default(now())

  @@index([voucherDate])
}

// ==========================================
// 6. DOUBLE-ENTRY ACCOUNTING & GENERAL LEDGER
// ==========================================

enum GlCategory {
  ASSET
  LIABILITY
  EQUITY
  REVENUE
  EXPENSE
}

model GlAccount {
  id             String       @id @default(cuid())
  code           String       @unique // e.g., "1010", "2010", "4010"
  nameEn         String
  nameBn         String
  category       GlCategory
  parentCode     String?
  isSystemLocked Boolean      @default(true)
  currentBalance Decimal      @default(0.00) @db.Decimal(15, 2)
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  journalLines   JournalLine[]
}

model JournalEntry {
  id            String        @id @default(cuid())
  entryNumber   String        @unique
  entryDate     DateTime      @db.Date
  referenceType String        // "COLLECTION_RECEIPT", "PAYMENT_VOUCHER", "INTEREST_ACCRUAL", "MANUAL_JV", "YEAR_END_CLOSING"
  referenceId   String?
  narration     String
  isPosted      Boolean       @default(true)
  createdById   String
  createdBy     User          @relation("JournalCreator", fields: [createdById], references: [id])
  createdAt     DateTime      @default(now())

  lines         JournalLine[]

  @@index([entryDate])
}

model JournalLine {
  id             String       @id @default(cuid())
  journalEntryId String
  journalEntry   JournalEntry @relation(fields: [journalEntryId], references: [id], onDelete: Cascade)
  glAccountCode  String
  glAccount      GlAccount    @relation(fields: [glAccountCode], references: [code])
  debit          Decimal      @default(0.00) @db.Decimal(15, 2)
  credit         Decimal      @default(0.00) @db.Decimal(15, 2)
  memberId       String?
  subAccountNo   String?
}

// ==========================================
// 7. AUTOMATED PENALTIES, NOTIFICATIONS & AUDIT
// ==========================================

model PenaltyAssessmentLog {
  id            String   @id @default(cuid())
  accountId     String
  accountType   String   // "LOAN", "TERM_DEPOSIT", "SHARE"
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
  recipientAddress String   // Phone number or Email
  subject          String?
  messageBody      String
  triggerReason    String   // "DEFAULTER_3_MONTHS", "INSTALLMENT_REMINDER", "RECEIPT_CONFIRMATION"
  deliveryStatus   String   // "SENT", "FAILED", "PENDING"
  providerResponse String?
  sentAt           DateTime @default(now())
}

model AuditLog {
  id         String   @id @default(cuid())
  userId     String
  user       User     @relation(fields: [userId], references: [id])
  action     String   // "CREATE_RECEIPT", "REVERSE_RECEIPT", "CREATE_MEMBER", "DISBURSE_LOAN", etc.
  entityType String
  entityId   String
  beforeData Json?
  afterData  Json?
  ipAddress  String?
  createdAt  DateTime @default(now())

  @@index([createdAt])
  @@index([entityType, entityId])
}
```

---

## 6. API Specification, Transaction Pipelines & Background Jobs

### 6.1 Core API Endpoints & Server Actions

#### 1. Dashboard & Multi-Horizon Analytics API
* **`GET /api/dashboard/analytics?range=daily|weekly|monthly|quarterly|yearly&date=YYYY-MM-DD`**
  * **Returns:**
    1. **KPI Summary Cards:**
       * Today's Total Collection (`৳`) & Receipt Count
       * This Week's Total Collection (`৳`)
       * This Month's Total Collection (`৳`) vs Last Month ($\%$ growth)
       * This Quarter's & This Year's Total Collection (`৳`)
       * Active Members Count, Total Savings Liability, Total Loan Portfolio Outstanding, Active Defaulters Count.
    2. **Time-Series Chart Datasets:**
       * `dailySeries`: Hourly or Last $30\text{ Days}$ daily collection breakdown.
       * `weeklySeries`: Last $12\text{ Weeks}$ collection vs disbursement comparison.
       * `monthlySeries`: All $12\text{ Months}$ of the selected year (Collections vs Withdrawals/Loans).
       * `quarterlySeries`: $Q1, Q2, Q3, Q4$ aggregated totals with year-over-year comparison.
       * `yearlySeries`: Multi-year ($5$-year) historical collection & asset growth trajectory.
    3. **Collection Breakdown by Receipt Code (`01` to `15`):** Donut/Bar chart showing exact distribution across Share Deposit (`01`), Loan Principal (`02`), Loan Interest (`03`), General Savings (`07`), Child/Monthly Savings (`08`), etc.

#### 2. Fast Member Lookup & Receipt Pre-fill API
* **`GET /api/members/lookup?q={memberNumberOrPhone}`**
  * **Latency Target:** $< 50\text{ ms}$.
  * **Returns:** Member identity (`memberNumber`, `fullNameEn`, `fullNameBn`, `photoUrl`, `signatureUrl`, `churchName`) + all active sub-accounts mapped directly to Receipt Codes `01`–`15`, including current balances, next installment due amounts, and any unpaid fines (`05`, `06`, `09`) so the teller sees suggested amounts immediately!

#### 3. Atomic Daily Collection Receipt Creation API
* **`POST /api/receipts`**
  * **Execution Inside `prisma.$transaction()` (Strict All-or-Nothing Pipeline):**
    1. Validate payload via Zod; verify `totalAmount` equals the exact sum of non-zero `lineItems`.
    2. Assign sequential `receiptNumber` and today's sequential `scrollNumber`.
    3. Create `CollectionReceipt` and `ReceiptLineItem` records.
    4. Loop through each non-zero line item (`rowCode` `01` to `15`):
       * **Code `01` (Share Deposit):** Increment `ShareAccount.totalBalance` and `totalShares`.
       * **Code `02` (Loan Principal):** Decrement `LoanAccount.principalOutstanding`, increment `principalPaid`, mark matching `LoanRepaymentSchedule` rows paid, and reset `consecutiveMissedCount = 0`. If `principalOutstanding == 0`, set loan status to `CLOSED` and release `LoanGuarantor` liens!
       * **Code `03` (Loan Interest):** Increment `LoanAccount.interestPaid`, update schedule.
       * **Code `04` (LPPF):** Increment `LoanAccount.lppfContributionPaid` and credit GL `2050`.
       * **Code `05` (Share Fine):** Decrement `ShareAccount.unpaidShareFine`.
       * **Code `06` (Loan Fine):** Decrement `LoanAccount.unpaidLoanFine`, increment `finePaid`.
       * **Code `07` (General Savings Deposit):** Increment `SavingsAccount.currentBalance` and upsert today's `SavingsDailyBalance` snapshot.
       * **Code `08` (Child/Monthly Savings):** Increment `TermDepositAccount.principalDeposited`, increment `paidInstallmentsCount`, mark `TermInstallmentSchedule` paid, and reset `consecutiveMissedCount = 0`.
       * **Code `09` (Deposit Fine):** Decrement `unpaidLateFine` on the target Savings/Term account.
       * **Codes `10`, `11` (Fee), `12`, `15`:** Credit the respective fee/miscellaneous revenue GL account.
       * **Code `11` (Sub-type `FDR_DEPOSIT`):** Credit `FdrAccount` principal and GL `2040`.
       * **Code `13` (Sub-type `FDR_LOAN_PRINCIPAL`):** Decrement `LoanAccount.principalOutstanding` on the FDR-backed loan.
       * **Code `14` (Sub-type `FDR_LOAN_INTEREST`):** Record interest paid on the FDR-backed loan.
    5. Create balanced `JournalEntry`:
       * **Debit:** `1010 - Cash in Hand` (or `1020 - Cash at Bank` if payment mode is Bank) for `totalAmount`.
       * **Credit:** Each corresponding `glAccountCode` from the line items.
    6. Create `AuditLog` entry and return printable receipt payload.

#### 4. Receipt Reversal / Void API
* **`POST /api/receipts/[id]/reverse`**
  * Reverses every sub-ledger balance mutation and creates an offsetting reversing `JournalEntry` while preserving the original audit trail.

#### 5. Member, Savings, Loan & Accounting CRUD APIs
* **`POST /api/members`**, **`PATCH /api/members/[id]`**, **`GET /api/members/[id]/id-card`**, **`GET /api/members/[id]/passbook`**
* **`POST /api/savings/term-deposits`**, **`POST /api/savings/fdr`**, **`POST /api/savings/run-biannual-interest`**
* **`POST /api/loans/apply`**, **`POST /api/loans/[id]/disburse`**, **`GET /api/loans/defaulters`**
* **`POST /api/vouchers`** (Withdrawals, Disbursements, Expenses)
* **`GET /api/reports/daily-scroll`**, **`GET /api/reports/cash-book`**, **`GET /api/reports/trial-balance`**, **`GET /api/reports/income-statement`**, **`GET /api/reports/balance-sheet`**, **`POST /api/accounting/year-end-close`**

---

### 6.2 Background Cron Pipelines (`src/jobs/scheduler.ts`)

1. **Daily EOD Savings Balance Snapshot (`Every Day at 23:55`):**
   * Records closing balance for all active `SavingsAccount` rows into `SavingsDailyBalance` so the 5th-to-end-of-month minimum balance query is instantaneous and auditable.
2. **Monthly Late Fee / Penalty Engine (`11th of Every Month at 00:05`):**
   * Checks if the 10th was a holiday in `HolidayCalendar`; if so, defers by $1\text{ business day}$.
   * Queries all `LoanRepaymentSchedule` and `TermInstallmentSchedule` items due on the 10th of the current month where `isPaid == false`.
   * Assesses late fees (`Code 06` for Loans, `Code 09` for MSS/CESS, `Code 05` for Shares), increments `consecutiveMissedCount`, and writes an idempotent record to `PenaltyAssessmentLog`.
3. **Automated Defaulter Alert Job (`11th of Every Month at 09:00 AM`):**
   * Finds all Loan and MSS/CESS accounts where `consecutiveMissedCount >= SystemSetting.defaulterMonthsThreshold` (default $3$).
   * Marks account status as `DEFAULTER`.
   * Sends bilingual SMS & Email notification:
     * **BN Template:** `"প্রিয় সদস্য [নাম] (সদস্য নং: [নম্বর]), খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ-এ আপনার হিসাব নং [হিসাব]-এর পরপর [X] মাসের কিস্তি বকেয়া রয়েছে। জরিমানা এড়াতে দ্রুত পরিশোধ করুন। যোগাযোগ: 01731402777"`
     * **EN Template:** `"Dear Member [Name] (ID: [No]), your CMCCUL Account [AccNo] has [X] consecutive overdue installments. Please settle your dues promptly. Contact: 01731402777"`
4. **Bi-Annual General Savings Interest Engine (`June 30 & December 31 at 18:00`):**
   * Computes $\min_{d \in [5, T_m]} B(d)$ for each of the $6\text{ months}$ in the half-year period, calculates simple interest, and creates a draft batch ready for one-click Manager posting.

---

## 7. Frontend Screens, Navigation & UI Blueprint

### 7.1 Simplified Left Sidebar Navigation (7 Top-Level Items Only)
Designed for zero confusion:
1. **🏠 Home & Analytics (`হোম ও ড্যাশবোর্ড`)** — Multi-timeframe collection graphs, KPI cards, quick buttons, defaulter alerts.
2. **🧾 Daily Collection Receipt (`দৈনিক আদায় রশিদ`)** — The digital replica of `pp.jpeg` + Today's Daily Scroll table below it.
3. **💸 Withdrawals & Vouchers (`উত্তোলন ও ভাউচার`)** — Savings withdrawal, loan disbursement, FDR encashment, and office expenses.
4. **👥 Members & ID Cards (`সদস্য ও আইডি কার্ড`)** — Searchable member directory, enrollment form, nominees, specimen signature, printable ID card & digital passbook.
5. **🏦 Savings, Schemes & FDR (`সঞ্চয়, প্রকল্প ও এফডিআর`)** — General Savings, Monthly Savings (5/10 yr), Child Education Savings (14/21 yr), FDR certificates, and Bi-Annual Interest calculator.
6. **📈 Loans & Defaulters (`ঋণ ও খেলাপি তালিকা`)** — Loan calculator, guarantor lien setup, installment ledger, and automated SMS/Email defaulter center.
7. **📊 Accounting & Reports (`হিসাবরক্ষণ ও প্রতিবেদন`)** — Daily Cash Scroll, Cash Book, Bank Ledger, Income-Expense Statement, Balance Sheet, Year-End Closing, and System Settings.

---

### 7.2 Detailed Wireframe: Screen 1 — Home & Analytics Dashboard (`/`)
* **Row 1: Instant Action Banner & Period Selector**
  * Giant Primary Button: **`[ + New Daily Collection Receipt (নতুন আদায় রশিদ) ]`**
  * Secondary Buttons: **`[ + New Member ]`**, **`[ + Withdrawal / Payment ]`**, **`[ Print Today's Scroll ]`**
  * Timeframe Filter Pills: **`[ Daily (দৈনিক) ]` `[ Weekly (সাপ্তাহিক) ]` `[ Monthly (মাসিক) ]` `[ Quarterly (ত্রৈমাসিক) ]` `[ Yearly (বার্ষিক) ]`** + Date Range Picker.
* **Row 2: 5 Big KPI Cards (Always Visible)**
  1. **Today's Collection (`আজকের আদায়`):** Amount in `৳` + number of receipts issued today.
  2. **Weekly Collection (`সাপ্তাহিক আদায়`):** Last 7 days / Current week total + trend indicator.
  3. **Monthly Collection (`মাসিক আদায়`):** Current month total vs previous month.
  4. **Quarterly Collection (`ত্রৈমাসিক আদায়`):** Current quarter ($Q1$–$Q4$) total.
  5. **Yearly Collection (`বার্ষিক আদায়`):** Current fiscal/calendar year total.
* **Row 3: Interactive Collection Charts**
  * **Left ($65\%$ width): Multi-Horizon Collection & Cashflow Bar/Area Chart:**
    * Dynamically switches X-axis based on selected tab (`Daily` -> days of month; `Weekly` -> weeks $1$–$12$; `Monthly` -> Jan–Dec; `Quarterly` -> $Q1$–$Q4$; `Yearly` -> $2022$–$2026$).
    * Displays **Total Collections (Emerald Green)** vs **Withdrawals/Disbursements (Rose Red)** and **Net Cash Flow Line (Navy Blue)**.
  * **Right ($35\%$ width): Collection Breakdown by Receipt Head (Codes `01`–`15`):**
    * Interactive Donut & Horizontal Progress List showing exact Taka and percentage collected per head (Share `01`, Loan Principal `02`, Loan Interest `03`, General Savings `07`, MSS/CESS `08`, FDR `11`, Fines `05/06/09`, etc.).
* **Row 4: Operational Widgets**
  * **Left:** **Recent 10 Receipts Collected Today** (with one-click `[Print]` and `[View]` buttons).
  * **Right:** **Urgent Defaulter & Maturity Alerts** (Members with $\ge 3$ missed installments + FDR/MSS accounts maturing this month).

---

### 7.3 Detailed Wireframe: Screen 2 — Digital Daily Collection Receipt (`/collections/new`)
Mirrors the exact layout of the physical paper receipt (`pp.jpeg`) side-by-side with a live Member Summary Card:

```
+-----------------------------------------------------------------------------------+-------------------------------+
| CHRISTIAN MITOBAYEE CO-OPERATIVE CREDIT UNION LTD.                                | MEMBER QUICK SUMMARY CARD     |
| খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ                                    | [Member Photo] [Signature]    |
| 70-D/1, Indira Road (West Rajabazar), Sher-e-Bangla Nagar, Dhaka-1207             | Name: Rosaline Gomes          |
|-----------------------------------------------------------------------------------| Church: Tejgaon Parish        |
| Receipt No (রশিদ নং): [ 20268 ]   Member No (সদস্য নং): [ 1042 🔍 ]  Date: [Today] | Phone: 017XXXXXXXX            |
| Name (নাম): Rosaline Gomes (রোজালিন গোমেজ)                                         |-------------------------------|
|===================================================================================| ACTIVE BALANCES & DUES:       |
| Account No (হিসাব নং) | Code | Description (বিবরণ)                    | Taka (টাকা) | • Share Bal: ৳ 5,000          |
|----------------------|------|---------------------------------------|-------------| • Gen Savings: ৳ 18,450       |
| [SH-1042          v] |  01  | Share Deposit (শেয়ার জমা)              | [      0.00]| • MSS (500/mo): Due ৳ 500     |
| [LN-1042-01       v] |  02  | Loan Repayment (ঋণ ফেরত)              | [   2000.00]| • Loan Outst.: ৳ 24,000       |
| [LN-1042-01       v] |  03  | Loan Interest/Service (ঋণের সুদ/সেবা মূল্য)| [    240.00]|   Next Inst: ৳ 2,240          |
| [LN-1042-01       v] |  04  | Loan Protection Fund (লোন নিরাপত্তা তহবিল)| [      0.00]|   Unpaid Fine: ৳ 0.00         |
| [SH-1042          v] |  05  | Share Fine (শেয়ারের জরিমানা)            | [      0.00]|                               |
| [LN-1042-01       v] |  06  | Loan Fine (ঋণের জরিমানা)               | [      0.00]| [Quick Fill Due Amounts ⚡]    |
| [GS-1042          v] |  07  | Savings Deposit (সঞ্চয় জমা)            | [    500.00]|-------------------------------|
| [MSS-1042-A       v] |  08  | Child/Monthly Savings (শিশু/মাসিক সঞ্চয়) | [    500.00]| [View Full Passbook Ledger]   |
| [MSS-1042-A       v] |  09  | Deposit Fine (জমার উপর জরিমানা)         | [      0.00]|                               |
| [FEE-GEN          v] |  10  | Admission/Loan Form (ভর্তি ফি/ফরম)      | [      0.00]|                               |
| [FDR / PASSBOOK   v] |  11  | Passbook/Form/FDR (পাশ বই/ফরম/স্থায়ী আমানত)| [      0.00]|                               |
| [FEE-DUP          v] |  12  | Duplicate Passbook/ID (ডুপ্লিকেট পাশ বই)  | [      0.00]|                               |
| [DEV / FDR-LOAN   v] |  13  | Dev/Cheque/FDR Loan (উন্নয়ন/স্থায়ী লোন আদায়)| [      0.00]|                               |
| [EDU / FDR-INT    v] |  14  | Edu Fund/FDR Int. (শিক্ষা/স্থায়ী সুদ আদায়) | [      0.00]|                               |
| [MISC             v] |  --  | Others (অন্যান্য) [Note: ____________]  | [      0.00]|                               |
|===================================================================================|                               |
|                                            Total Taka (মোট টাকা) =  |  ৳ 3,240.00 |                               |
|-----------------------------------------------------------------------------------|                               |
| Taka in Words (টাকা কথায়): Three Thousand Two Hundred Forty Taka Only              |                               |
|                           (তিন হাজার দুইশত চল্লিশ টাকা মাত্র)                        |                               |
| Scroll No (স্ক্রল নং): [ 14 ]          Payment Mode: (•) Cash ( ) Bank ( ) bKash   |                               |
|-----------------------------------------------------------------------------------|                               |
| [ Cancel / Clear (Esc) ]               [ 💾 Save & Print Receipt (Ctrl + Enter) ] |                               |
+-----------------------------------------------------------------------------------+-------------------------------+
```
* **Smart UX Feature — `[Quick Fill Due Amounts ⚡]` Button:** Clicking this button (or pressing `F9`) automatically populates rows `02`, `03`, `06`, `08`, and `09` with the member's exact scheduled monthly loan and MSS installment dues! The accountant simply verifies the cash handed over by the member and hits `Enter`.

---

## 8. Security, Data Protection & Implementation Roadmap for Claude Code

### 8.1 Security & Data Integrity Controls
1. **Role-Based Access Control (RBAC):**
   * `TELLER`: Can create Collection Receipts, view Member Profiles, and view own Daily Scroll.
   * `ACCOUNTANT`: All Teller permissions + Payment Vouchers, Member Enrollment, Loan Schedules, and Financial Reports.
   * `MANAGER` / `SUPER_ADMIN`: All Accountant permissions + Reverse Receipts, Approve Loans, Change Interest Rates, Run Bi-Annual Interest Posting, Run Year-End Closing, and Manage Users.
   * `AUDITOR`: Read-only access to all ledgers, receipts, audit logs, and financial statements.
2. **Immutable Financial Audit Trail:** Every receipt, voucher, loan approval, and balance update records `userId`, timestamp, IP address, and `beforeData`/`afterData` JSON snapshots in `AuditLog`.
3. **Automated Encrypted Backups:** A daily cron script runs `pg_dump` compressed with `gzip` and encrypted via AES-256, keeping $30$ daily and $12$ monthly restore points, plus a one-click **"Download Database Backup"** button in Admin Settings for the cooperative manager.

---

### 8.2 Step-by-Step Build Execution Plan for Claude Code (Opus)

Execute the build in the following sequential phases without skipping any step:

* **Phase 1: Project Initialization & Database Setup**
  1. Initialize Next.js 15 (App Router, TypeScript, Tailwind CSS, Shadcn UI).
  2. Configure Prisma with the exact `schema.prisma` from Section 5.
  3. Create `prisma/seed.ts` to seed:
     * Organization metadata for **Christian Mitobayee Co-operative Credit Union Ltd.**
     * Complete Chart of Accounts (`GlAccount` codes `1010` to `5090`).
     * Default `SchemeProductConfig` slabs for 5-yr & 10-yr MSS and 14-yr & 21-yr Child Education Savings.
     * Default Admin, Manager, and Accountant user accounts.
     * Sample realistic members, accounts, and historical receipts across daily, weekly, monthly, quarterly, and yearly spans so the Analytics Dashboard is rich and verifiable immediately on first launch.

* **Phase 2: Bilingual (EN/BN) Infrastructure & Core Financial Utilities**
  1. Build the `LanguageProvider` (`en` default, `bn` secondary) with complete translation dictionaries covering every label, receipt row (`01`–`15`), navigation item, and report header.
  2. Build `src/lib/number-to-words.ts` supporting both English Taka-in-words and Bengali `টাকা (কথায়)` conversion, plus Bengali-to-ASCII numeral normalization (`০-৯` $\rightarrow$ `0-9`).
  3. Build `src/lib/interest-calculator.ts` implementing the exact 5th-to-end-of-month minimum balance rule for General Savings, compound interest + bonus for MSS/CESS, and reducing/flat loan amortization.

* **Phase 3: Executive Analytics Dashboard (Home Screen)**
  1. Build the `/api/dashboard/analytics` endpoint aggregating Daily, Weekly, Monthly, Quarterly, and Yearly collections.
  2. Build the Home Dashboard UI with the 5 KPI cards, interactive timeframe tabs, Recharts Bar/Area cashflow charts, Receipt Code `01`–`15` breakdown chart, recent receipts table, and defaulter alert panel.

* **Phase 4: Member Management, Nominees & Printable ID Card**
  1. Build Member Enrollment form with EN/BN name inputs, Church (`মণ্ডলী`) field, photo/signature upload, and dynamic $1$–$3$ Nominee builder with $100\%$ share validation.
  2. Build Member Profile view with tabs for Overview, Passbook Ledger, Active Schemes, Loans, Guarantors, and the Printable CR80 ID Card component.

* **Phase 5: Digital Daily Collection Terminal (The `pp.jpeg` Receipt Engine)**
  1. Build `/collections/new` mirroring the physical receipt with keyboard navigation (`Enter`/`Tab` flow), live Member Lookup sidebar, `[Quick Fill Due Amounts ⚡]`, dynamic sub-account dropdowns for rows `01`–`15`, auto Taka-in-words, and atomic `prisma.$transaction` posting.
  2. Build the Printable Receipt view (supports A5/Half-Page and Thermal POS print layouts with CMCCUL Bengali/English header, Receipt No, Member No, Scroll No, and signature lines for `জমাদানকারীর স্বাক্ষর` and `আদায়কারীর স্বাক্ষর`).
  3. Build the Daily Cash Scroll table and Payment/Withdrawal Voucher module.

* **Phase 6: Savings Schemes (General, MSS, Child Education, FDR) & Loan Module**
  1. Build account opening and management screens for General Savings, MSS (5/10 yr), Child Education Savings (14/21 yr with 1 day–12 yr age validation and document upload), and FDR.
  2. Build the Bi-Annual Interest Calculation & Posting screen (June & December).
  3. Build Loan Application, Guarantor Lien Locking (`Share`/`Savings` hold verification), Disbursement, Late Fee assessment, and Automated Defaulter SMS/Email notification center.

* **Phase 7: Financial Reports, Balance Sheet & Verification**
  1. Build Cash Book, Bank Ledger, Trial Balance, Income-Expense Statement, Balance Sheet, and Year-End Financial Closing Wizard.
  2. Run end-to-end verification of all calculations, keyboard shortcuts, print stylesheets, and EN/BN language switching.