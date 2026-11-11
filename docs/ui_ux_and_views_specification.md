# 05 — UI/UX Design System, Localization & View Blueprints
## Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)

> **Claude Code Context Directive:**
> Load this specification file whenever building or modifying React/Next.js layouts, pages, Shadcn UI components, Recharts analytics widgets, keyboard navigation hooks, bilingual translation dictionaries (`en.json` / `bn.json`), input formatters, or `@media print` / PDF templates.

---

## 1. Dual-Layout Paradigm & Ergonomic Design Laws

The platform serves two distinct operational environments that share the same backend APIs but render specialized layouts based on the authenticated user's role and viewport:

### 1.1 Desktop Back-Office Layout (`(backoffice)` Route Group)
* **Target Roles:** `SUPER_ADMIN`, `MANAGER`, `ACCOUNTANT`, `TELLER`, `AUDITOR`.
* **Ergonomic Laws for Non-Tech-Savvy Cooperative Accountants:**
  1. **Zero-Friction Persistent Sidebar:** A high-contrast left sidebar (`260px` fixed width) with **7 top-level navigation items only**. Never hide core features inside nested dropdowns deeper than $1$ level.
  2. **10-Key Numpad Keyboard Flow:** Tellers and accountants operate predominantly with their right hand on a physical 10-key numeric keypad. Every transaction screen must support full keyboard traversal (`Enter` / `Down Arrow` to advance rows, `Up Arrow` to go back, `F9` to auto-fill due amounts, `Ctrl + Enter` to Save & Print, `Esc` to clear).
  3. **Paper-Mirror Visual Fidelity:** The Digital Collection Terminal (`/collections/new`) visually mirrors CMCCUL's physical printed receipt (`রশিদ`) row-for-row (Codes `01` through `14` + `15 Others`), eliminating training friction for staff transitioning from paper books.
  4. **High-Contrast Financial Typography:**
     * Base font size: minimum `16px` (`text-base`).
     * Primary fonts: `Inter` (English/Numbers) paired with `Noto Sans Bengali` / `Hind Siliguri` (Bengali script).
     * All monetary columns, account numbers, and receipt codes **must** apply `font-mono tabular-nums text-right` so decimal points align vertically across every table and receipt row.

### 1.2 Mobile Field Officer Layout (`(field-mobile)` Route Group)
* **Target Role:** `FIELD_OFFICER` (*Math Kormi* / Parish Collector) operating on Android smartphones in the field.
* **Ergonomic Laws for Field Mobility:**
  1. **Thumb-Zone Bottom Navigation Bar:** Fixed 4-tab bottom bar (`64px` height):
     * `📋 Today's Due List (আজকের আদায় তালিকা)`
     * `🔍 Member Search (সদস্য খুঁজুন)`
     * `📦 My Batch (আমার ব্যাচ)`
     * `👤 Profile (প্রোফাইল)`
  2. **Large Touch Targets:** Every interactive button, row card, and numpad key must have a minimum hit target of $\ge 48\text{px} \times 48\text{px}$.
  3. **2-Tap Quick *Kisti* Collection Modal:** Tapping a member card opens a bottom sheet pre-populated with their expected General Savings (`07`), MSS/CESS (`08`), and Loan (`02`/`03`) dues. The officer taps **[Confirm Cash Received]** to stage the `CollectionBatchItem` and generate a provisional slip in $2$ taps.
  4. **Slow-Network Resilience Banner:** Displays an inline connection status badge (`Online` / `Slow Network — Saving with Idempotency Key`) and prevents duplicate submissions via disabled button states during in-flight requests.

### 1.3 Semantic Color System (Tailwind CSS Tokens)

| Semantic Purpose | Color Name | Hex Code | Tailwind Utility Classes |
| :--- | :--- | :--- | :--- |
| **Primary Brand & Navigation** | Royal Navy Blue | `#1E3A8A` | `bg-blue-900 text-white border-blue-800` |
| **Cash Inflow / Collections / Credits** | Emerald Green | `#059669` | `bg-emerald-600 text-emerald-700 border-emerald-200` |
| **Cash Outflow / Withdrawals / Expenses** | Rose Red | `#E11D48` | `bg-rose-600 text-rose-700 border-rose-200` |
| **Pending Dues / Lien Locks / Warnings** | Amber Gold | `#D97706` | `bg-amber-600 text-amber-700 border-amber-200` |
| **Defaulter Alert ($\ge 3$ Months Missed)** | Crimson Danger | `#991B1B` | `bg-red-800 text-red-900 border-red-300` |
| **Paper Receipt Canvas Background** | Warm Ledger Cream | `#FFFDF9` | `bg-[#FFFDF9] border-stone-300` |

---

## 2. Bangladeshi Localization, Bilingual Toggle & Validation Standards

### 2.1 Instant Bilingual Switching (`[ EN | বাংলা ]`)
* **Default Language:** English (`en`).
* **Secondary Language:** Bengali (`bn`).
* **Top Header Toggle:** A prominent segmented pill `[ EN | বাংলা ]` in the top global bar switches the active locale instantaneously via React Context (`LanguageProvider`) and persists to both the `NEXT_LOCALE` cookie and `User.preferredLanguage`.
* **Zero Form-State Loss Rule:** Toggling between `EN` and `বাংলা` while an accountant is halfway through typing a 15-code receipt **must not** unmount the form or reset React Hook Form state. It dynamically swaps labels, numeral glyphs (`1,250.00` $\leftrightarrow$ `১,২৫০.০০`), and the live "Taka in Words" (`টাকা কথায়`) preview in place.

### 2.2 Bangladeshi Number, Currency, Numeral & Date Utilities (`src/lib/formatters.ts`)

```typescript
// src/lib/formatters.ts
import Decimal from 'decimal.js';

const EN_TO_BN_DIGITS: Record<string, string> = {
  '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪',
  '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯',
};

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

/**
 * Normalizes Bengali keyboard digits (Avro/Bijoy ০-৯) to standard ASCII (0-9)
 * MUST be attached to every numeric <input onChange> handler.
 */
export function normalizeBengaliDigits(input: string): string {
  return input
    .replace(/[০-৯]/g, (char) => BN_TO_EN_DIGITS[char] ?? char)
    .replace(/[^0-9.]/g, '');
}

/**
 * Formats a Decimal/string amount in South Asian Lakh/Crore grouping (e.g., ৳ 12,50,000.00)
 */
export function formatBdt(
  amount: Decimal | string | number,
  locale: 'en' | 'bn' = 'en',
  showSymbol = true
): string {
  const dec = new Decimal(amount || 0).toFixed(2);
  const [intPart, decPart] = dec.split('.');
  const isNegative = intPart.startsWith('-');
  const cleanInt = isNegative ? intPart.slice(1) : intPart;

  // South Asian Lakh/Crore comma placement: last 3 digits, then pairs of 2
  let formattedInt = cleanInt;
  if (cleanInt.length > 3) {
    const lastThree = cleanInt.slice(-3);
    const otherNumbers = cleanInt.slice(0, -3);
    formattedInt =
      otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + lastThree;
  }

  const combined = `${isNegative ? '-' : ''}${formattedInt}.${decPart}`;
  const localizedDigits =
    locale === 'bn'
      ? combined.replace(/[0-9]/g, (d) => EN_TO_BN_DIGITS[d] ?? d)
      : combined;

  return showSymbol ? `৳ ${localizedDigits}` : localizedDigits;
}

/**
 * Strictly formats dates as DD-MM-YYYY (e.g., 11-11-2026), never US MM/DD/YYYY
 */
export function formatDateBd(dateInput: Date | string, locale: 'en' | 'bn' = 'en'): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = String(d.getFullYear());
  const formatted = `${day}-${month}-${year}`;

  return locale === 'bn'
    ? formatted.replace(/[0-9]/g, (c) => EN_TO_BN_DIGITS[c] ?? c)
    : formatted;
}
```

### 2.3 Strict Bangladeshi KYC Input Validations (`src/lib/validations/kyc.ts`)
1. **Bangladesh Mobile Number (`mobileNumber`):**
   * Regex: `^01[3-9]\d{8}$` (Must be exactly $11$ digits starting with `013`, `014`, `015`, `016`, `017`, `018`, or `019`). Automatically strips `+88` or spaces before validation.
2. **National ID (NID) & Birth Registration Number (`nidOrBirthCertNo`):**
   * Regex: `^(?:\d{10}|\d{13}|\d{17})$`
   * Accepts **10-digit** Smart NID, **13-digit** legacy NID, or **17-digit** NID (with 4-digit birth year) / Birth Registration Certificate number.
3. **Nominee Share Allocation (`nominees`):**
   * Up to $3$ nominees per member/account. Form submission is blocked unless:
     $$\sum_{i=1}^{n} \text{sharePercentage}_i === 100.00\%$$
4. **Child Education Savings (CESS) Age Guard:**
   * When `schemeType === 'CHILD_EDUCATION_SAVINGS'`, the form dynamically calculates the child's exact age (`years`, `months`, `days`) from `childDateOfBirth` to `startDate` and displays a green badge if $1\text{ day} \le \text{Age} \le 12\text{ years}$, or blocks submission with a bilingual error banner if $> 12\text{ years}$.

---

## 3. Navigation Architecture & Global Action Bar

### 3.1 Simplified 7-Item Left Sidebar (Desktop)
1. **🏠 Home & Analytics (`হোম ও ড্যাশবোর্ড`)** $\longrightarrow$ `/`
2. **🧾 Daily Collection Receipt (`দৈনিক আদায় রশিদ`)** $\longrightarrow$ `/collections/new` *(Includes Daily Cash Scroll & Field Batch Reconciliation tabs)*
3. **💸 Withdrawals & Vouchers (`উত্তোলন ও ভাউচার`)** $\longrightarrow$ `/vouchers`
4. **👥 Members & ID Cards (`সদস্য ও আইডি কার্ড`)** $\longrightarrow$ `/members`
5. **🏦 Savings, Schemes & FDR (`সঞ্চয়, প্রকল্প ও এফডিআর`)** $\longrightarrow$ `/savings`
6. **📈 Loans, Leases & Defaulters (`ঋণ, ইজারা ও খেলাপি`)** $\longrightarrow$ `/loans`
7. **📊 Accounting, Reports & Vault (`হিসাবরক্ষণ, প্রতিবেদন ও ভল্ট`)** $\longrightarrow$ `/accounting`

### 3.2 Global Top Action Bar & Keyboard Shortcuts
Visible on every back-office screen:
* **Global Omni-Search (`Ctrl + K`):** Instant command palette searching members by **Member No (`সদস্য নং`)**, **Passbook No (`পাশবই নং`)**, **Account No (`হিসাব নং`)**, **Mobile Number**, or **Name (EN/BN)**.
* **Quick Action Hotkeys:**
  * `F2` $\longrightarrow$ Open **New Daily Collection Receipt** (`/collections/new`)
  * `F4` $\longrightarrow$ Open **New Payment / Withdrawal Voucher** (`/vouchers/new`)
  * `F8` $\longrightarrow$ Open **New Member Enrollment** (`/members/new`)
  * `F9` $\longrightarrow$ **Quick Fill Due Amounts** (when inside the Collection Receipt terminal)
* **Bilingual Switcher:** `[ EN | বাংলা ]`

---

## 4. Core Screen Blueprints & Wireframes

### 4.1 Screen 1: Executive Analytics Dashboard (`/`)
Designed for the President, Secretary, Manager, and Accountant to see complete cooperative health at a glance:

* **Row 1 — Quick Actions & Horizon Selector Bar:**
  * Primary Action: **`[ + New Daily Collection Receipt (F2) ]`** (Emerald Green)
  * Secondary Actions: **`[ + Withdrawal / Voucher (F4) ]`**, **`[ + Enroll Member (F8) ]`**, **`[ Print Today's Scroll ]`**
  * Horizon Tabs: **`[ Daily (দৈনিক) ]` `[ Weekly (সাপ্তাহিক) ]` `[ Monthly (মাসিক) ]` `[ Quarterly (ত্রৈমাসিক) ]` `[ Yearly (বার্ষিক) ]`** + Date Picker (`DD-MM-YYYY`).
* **Row 2 — 5 Primary Collection KPI Cards + 4 Portfolio Health Cards:**
  * **Card 1:** Today's Collection (`আজকের আদায়`) — `৳` total + receipt count + Target vs. Actual progress bar.
  * **Card 2:** Weekly Collection (`সাপ্তাহিক আদায়`) — Current week `৳` + `%` trend vs. prior week.
  * **Card 3:** Monthly Collection (`মাসিক আদায়`) — Current month `৳` + `%` growth vs. last month.
  * **Card 4:** Quarterly Collection (`ত্রৈমাসিক আদায়`) — Current quarter ($Q1$–$Q4$) `৳`.
  * **Card 5:** Yearly Collection (`বার্ষিক আদায়`) — Fiscal/Calendar year cumulative `৳`.
  * **Portfolio Strip:** Active Members (`সক্রিয় সদস্য`), Total Savings & FDR Held (`মোট আমানত তহবিল`), Active Loan & Lease Portfolio (`চলমান ঋণ ও ইজারা`), and Cash-in-Hand (`1010`) vs. Bank/MFS (`1020`/`1030`) balances.
* **Row 3 — Interactive Recharts Visual Analytics:**
  * **Left ($65\%$ width): Multi-Horizon Cashflow Composed Chart (`Recharts ComposedChart`):**
    * X-axis dynamically adapts to the active Horizon Tab (`Daily` = last 30 days; `Weekly` = 12 weeks; `Monthly` = Jan–Dec; `Quarterly` = Q1–Q4; `Yearly` = 5-year trend).
    * Renders **Collections Bar (`#059669`)**, **Withdrawals & Loan Disbursements Bar (`#E11D48`)**, and **Net Cashflow Line (`#1E3A8A`)** with Lakh/Crore formatted tooltips.
  * **Right ($35\%$ width): Collection Breakdown by Receipt Head (Codes `01`–`15`):**
    * Interactive Donut Chart + scrollable progress list showing exact `৳` and `%` share collected across Share (`01`), Loan Principal (`02`), Loan Interest (`03`), LPPF (`04`), Fines (`05`/`06`/`09`), General Savings (`07`), MSS/CESS (`08`), and FDR (`11`).
* **Row 4 — Operational Action Tables:**
  * **Left ($50\%$ width):** **Last 10 Receipts Issued Today** with instant `[🖨️ Print]` and `[👁️ View]` buttons.
  * **Right ($50\%$ width):** **Urgent Defaulter Watchlist ($\ge 3$ Consecutive Missed Months) & Maturing Accounts** with one-click `[📲 Send SMS Alert]` and `[📄 Print তাগিদ পত্র]` actions.

---

### 4.2 Screen 2: The 15-Code Digital Collection Receipt Terminal (`/collections/new`)
This screen is a pixel-accurate interactive replica of CMCCUL's physical paper receipt (`pp.jpeg`), paired with a live Member Quick Summary panel on the right:

```text
+---------------------------------------------------------------------------------------+----------------------------------+
| CHRISTIAN MITOBAYEE CO-OPERATIVE CREDIT UNION LTD.                                    | MEMBER 360° QUICK SUMMARY        |
| খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ                                        | +---------+  +-----------------+ |
| 70-D/1, Indira Road (West Rajabazar), Sher-e-Bangla Nagar, Dhaka-1207                 | | Photo   |  | Specimen Sig.   | |
| Phone: 01731402777 | Reg No: 164/2001, Amended: 69/2010                               | | 3.5x4.5 |  | (নমুনা স্বাক্ষর)   | |
|---------------------------------------------------------------------------------------| +---------+  +-----------------+ |
| Receipt No (রশিদ নং): [ 20268 ]  Member No (সদস্য নং): [ 1042 🔍 ]  Date: [11-11-2026] | Name: Rosaline Gomes             |
| Name (নাম): Rosaline Gomes (রোজালিন গোমেজ)          Scroll No (স্ক্রল নং): [ 14 ]       | নাম: রোজালিন গোমেজ                |
|=======================================================================================| Parish: Tejgaon Catholic Church  |
| Account No (হিসাব নং)   | Code | Description (বিবরণ)                     | Taka (টাকা) | Mobile: 01711223344              |
|------------------------|------|----------------------------------------|--------------|----------------------------------|
| [SH-1042            v] |  01  | Share Deposit (শেয়ার জমা)               | [       0.00]| ACTIVE ACCOUNTS & CURRENT DUES:  |
| [LN-1042-01         v] |  02  | Loan Repayment (ঋণ ফেরত)               | [    2000.00]| • Share (SH-1042): ৳ 5,000.00    |
| [LN-1042-01         v] |  03  | Loan Interest/Service (ঋণের সুদ/সেবা মূল্য)| [     240.00]| • Gen. Savings:    ৳ 18,450.00   |
| [LN-1042-01         v] |  04  | Loan Protection Fund (লোন নিরাপত্তা তহবিল)| [       0.00]| • MSS (500/mo):    ৳ 15,000.00   |
| [SH-1042            v] |  05  | Share Fine (শেয়ারের জরিমানা)             | [       0.00]|   -> Due This Mo:  ৳ 500.00      |
| [LN-1042-01         v] |  06  | Loan Fine (ঋণের জরিমানা)                | [       0.00]| • Gen. Loan (LN-1042-01):        |
| [GS-1042            v] |  07  | Savings Deposit (সঞ্চয় জমা)             | [     500.00]|   -> Principal Out: ৳ 24,000.00  |
| [MSS-1042-A  [+Split]] |  08  | Child/Monthly Savings (শিশু/মাসিক সঞ্চয়)  | [     500.00]|   -> Next Kisti:    ৳ 2,240.00   |
| [MSS-1042-A         v] |  09  | Deposit Fine (জমার উপর জরিমানা)          | [       0.00]|   -> Unpaid Fines:  ৳ 0.00       |
| [Sub: Admission Fee v] |  10  | Admission/Loan Form (ভর্তি ফি/ফরম)       | [       0.00]|----------------------------------|
| [Sub: FDR / Passbk  v] |  11  | Passbook/Form/FDR (পাশ বই/ফরম/স্থায়ী আমানত)| [       0.00]| [⚡ Quick Fill Due Amounts (F9)]  |
| [Sub: Dup. Passbook v] |  12  | Duplicate Passbook/ID (ডুপ্লিকেট পাশ বই)   | [       0.00]|----------------------------------|
| [Sub: FDR Loan Prin v] |  13  | Dev/Cheque/FDR Loan (উন্নয়ন/স্থায়ী লোন আদায়)| [       0.00]| [📖 Open Full Member Passbook]   |
| [Sub: FDR Loan Int  v] |  14  | Edu Fund/FDR Int. (শিক্ষা/স্থায়ী সুদ আদায়)  | [       0.00]|                                  |
| [MISC               v] |  15  | Others (অন্যান্য) [Note: _____________]  | [       0.00]|                                  |
|=======================================================================================|                                  |
|                                              Total Taka (মোট টাকা) =   |  ৳ 3,240.00  |                                  |
|---------------------------------------------------------------------------------------|                                  |
| Taka in Words (EN): Three Thousand Two Hundred Forty Taka Only                        |                                  |
| টাকা (কথায়) (BN):    তিন হাজার দুইশত চল্লিশ টাকা মাত্র                                     |                                  |
|---------------------------------------------------------------------------------------|                                  |
| Payment Mode: (•) Cash  ( ) Bank Transfer  ( ) Cheque  ( ) bKash/Nagad  Ref: [______] |                                  |
|---------------------------------------------------------------------------------------|                                  |
| [ Esc: Clear Form ]                        [ 💾 Save & Print Receipt (Ctrl + Enter) ] |                                  |
+---------------------------------------------------------------------------------------+----------------------------------+
```

#### Mandatory Interactive Behaviors on Screen 2:
1. **10-Key Numpad Flow:**
   * Focus starts in `Member No (সদস্য নং)`. Typing `1042` and pressing `Enter` fetches the member in $<50\text{ ms}$, populates all account numbers in the left column (`হিসাব নং`), and moves focus to Row `01` (`Taka` input).
   * Pressing `Enter` or `Down Arrow` inside any `Taka` input advances focus to the next row (`01` $\rightarrow$ `02` $\rightarrow \dots \rightarrow$ `15`). Pressing `Up Arrow` moves to the previous row.
   * Pressing `F9` (or clicking `[⚡ Quick Fill Due Amounts]`) populates rows `02`, `03`, `05`, `06`, `08`, and `09` with the exact scheduled dues and unpaid fines.
   * Pressing `Ctrl + Enter` submits the receipt atomically and opens the browser print dialog (`window.print()`).
2. **Multi-Account Row Splitting (`[+ Split]`):**
   * If a member holds two accounts under Row `08` (e.g., an MSS account `MSS-1042-A` and a Child Education account `CESS-1042-B`), clicking `[+ Split]` duplicates Row `08` so both accounts can be paid on a single receipt.

---

### 4.3 Screen 3: Member 360° Profile, Specimen Signature Modal & Passbook (`/members/[id]`)
* **Header Banner:** Member Photo, Full Name (EN & BN), `memberNumber`, `passbookNumber`, Parish/Church (`মণ্ডলী`), Mobile Number, Status badge (`ACTIVE` / `DEFAULTER`), and **[🪪 Print CR80 ID Card]** button.
* **6 Unified Tabs:**
  1. **Overview & KYC:** Personal details, Present/Permanent address, Parish, and assigned Field Officer/Area.
  2. **Nominees (`নমিনী`):** Visual share allocation bar ($100\%$ total across up to $3$ nominees) with nominee photos and NID numbers.
  3. **Share & Savings Accounts:** Live cards for `ShareAccount` (`01`), `SavingsAccount` (`07` — including 5th-to-30th qualifying minimum balance tracker for each month of the current half-year), `TermDepositAccount` (`08` — MSS & CESS progress bars + uploaded Child Birth Certificate preview), and `FdrAccount` (`11`).
  4. **Loans & Asset Leases:** Active/Historical `LoanAccount` and `LeaseAccount` schedules, payment progress bars, and early settlement calculator.
  5. **Guarantor & Lien Exposure (`জামিনদার ও জামানত লক`):** Shows both (a) guarantors backing this member's loans and (b) loans of *other* members where this member is a guarantor, highlighting exact `lienLockedAmount` vs. `MaxWithdrawable` balance.
  6. **Chronological Digital Passbook (`পাশবই লেজার`):** Filterable, printable `SubLedgerTransaction` table showing Date, Receipt/Voucher No, Code, Debit, Credit, and Running Balance.
* **Mandatory Specimen Signature Verification Modal (On Withdrawals):**
  * Whenever an accountant clicks **[Withdraw Savings]**, **[Refund Share]**, or **[Encash Maturity]**, a high-priority modal pops up displaying the member's enlarged **Specimen Signature (`নমুনা স্বাক্ষর`)** and **Photo** alongside a mandatory checkbox: `[x] I have physically verified the member's signature against the voucher.`

---

### 4.4 Screen 4: Daily Cash Scroll (`দৈনিক স্ক্রল বহি`) & Manager Batch Reconciliation Desk
* **Tab A — Daily Cash Scroll Matrix (`/collections/scroll`):**
  * Displays all receipts collected on the selected date ordered by `scrollNumber` (`1, 2, 3...`).
  * Columns represent `Scroll No`, `Receipt No`, `Member No`, `Member Name`, followed by individual columns for Codes `01` through `15`, and `Row Total`.
  * Bottom sticky footer row displays the exact column sum for each Code (`01`–`15`) and the **Grand Total Daily Collection**, reconciling directly with physical cash in the drawer.
* **Tab B — Two-Stage Field Batch Reconciliation Desk (`/collections/batches`):**
  * Split-screen view for the `MANAGER`:
    * **Left Pane:** List of today's `SUBMITTED` Field Officer batches showing `officerName`, `areaName`, `itemCount`, `totalExpectedCash`, and status badge.
    * **Right Pane:** Line-by-line inspection of all `CollectionBatchItem` slips in the selected batch, a physical cash denomination counter ($1000, 500, 200, 100, 50, 20, 10\text{ BDT}$ notes), an input for `totalSubmittedCash`, and the **`[✅ Verify & Post Batch to Main Ledger]`** button.

---

### 4.5 Screen 5: Access Credentials Vault Manager UI (`/accounting/credentials-vault`)
* **Security Header:** Displays active encryption standard badge (`AES-256-GCM Authenticated Encryption | Zero-Plaintext Rest Storage`).
* **Category Filter Pills:** `All`, `Banking`, `MFS Merchant (bKash/Nagad)`, `SMS Gateway`, `Govt Portal`, `Server & IT`.
* **Vault Table Columns:**
  * `Service Title & URL`
  * `Category Badge`
  * `Username / Merchant ID` (with one-click `[📋 Copy]` button)
  * `Secret / Password`: Always rendered as `••••••••••••`
  * `Allowed Roles` (`SUPER_ADMIN`, `MANAGER`)
  * `Last Rotated Date` (`DD-MM-YYYY`)
  * `Actions`: **`[🔐 Reveal (PIN)]`**, **`[🔄 Rotate Secret]`**, **`[📜 Access Log]`**
* **Step-Up PIN Reveal Modal:**
  * Clicking **`[🔐 Reveal (PIN)]`** opens a modal prompting for the user's 6-digit Security PIN (or password) and an optional reason.
  * Upon `POST /api/credentials/[id]/reveal` success, the decrypted password is shown inside a monospace box with a `[Copy Secret]` button and a live **30-second countdown progress bar**, after which the state automatically wipes the plaintext from React memory and re-masks it.

---

## 5. Print & PDF Stylesheet Specifications (`@media print`)

All printable views must use dedicated `@media print` CSS rules that hide the sidebar, top bar, and action buttons (`print:hidden`), force high-contrast black ink on white backgrounds, and lock exact physical paper dimensions:

### 5.1 Official 15-Code Money Receipt (`রশিদ`) — A5 Dual-Copy & $80\text{mm}$ Thermal POS
* **A5 Landscape Dual-Copy Mode (`210mm x 148mm`):** Prints two side-by-side copies on a single A5 sheet: **Left = Office Copy (`অফিস কপি`)**, **Right = Member Copy (`সদস্য কপি`)**.
* **Header:** CMCCUL Logo, `খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ` (`Christian Mitobayee Co-operative Credit Union Ltd.`), `৭০-ডি/১, ইন্দিরা রোড (পশ্চিম রাজাবাজার), শেরে-বাংলা নগর, ঢাকা-১২০৭`, `ফোন: ০১৭৩১৪০২৭৭৭`, `রেজিঃ- ১৬৪/২০০১, সংশোধিত রেজিঃ- ৬৯/২০১০`.
* **Meta Row:** `রশিদ নং (Receipt No)`, `সদস্য নং (Member No)`, `স্ক্রল নং (Scroll No)`, `তারিখ (Date: DD-MM-YYYY)`, `নাম (Name)`.
* **Body Table:** Full 15-row grid (`হিসাব নং | কোড ০১-১৫ | বিবরণ | টাকা`) + `মোট টাকা (Total)` + `টাকা কথায় (Taka in Words)`.
* **Footer Signatures:** Three signature blocks at the bottom:
  1. `জমাদানকারীর স্বাক্ষর` (Depositor's Signature)
  2. `আদায়কারীর স্বাক্ষর` (Collector's Signature — auto-stamps collector name & timestamp)
  3. `ব্যবস্থাপক / ক্যাশিয়ার` (Manager / Cashier)

### 5.2 Automated CR80 Member ID Card (`85.6mm x 54mm`)
* Exact credit-card physical dimensions (`@page { size: 85.6mm 54mm; margin: 0; }`).
* **Front Side:** CMCCUL Header & Logo, Member Passport Photo, Full Name (BN & EN), `সদস্য নং (Member No)`, `মণ্ডলী (Parish/Church)`, `রক্তের গ্রুপ (Blood Group)`, Member Specimen Signature, and Authorized President/Secretary Signature.
* **Back Side:** Present Address, Emergency Phone, High-Density QR Code (encoding `https://cmccul.org/members/{memberNumber}`), and Return-If-Found notice with CMCCUL Indira Road address and phone `01731402777`.

### 5.3 Official Certificates & Statutory Printables
1. **Daily Field Collection Sheet (`দৈনিক মাঠ আদায় শীট` — A4 Landscape):** Compact clipboard-ready table filtered by `Area / Parish` and `Field Officer`, listing each member's `Member No`, `Name`, `Phone`, `Expected Savings`, `Expected MSS`, `Expected Loan Kisti`, and blank handwriting columns for physical field tick-marking.
2. **Fixed Deposit Receipt Certificate (`স্থায়ী আমানত সনদপত্র — FDR Certificate` — A4 Portrait):** Ornate bordered certificate showing Certificate No, Member Name, Nominee Name, Principal Amount (`৳` & Words), Interest Rate, Start Date, Maturity Date, Maturity Value, and dual signature blocks (President, Secretary, Manager).
3. **Asset Lease Ownership Transfer Certificate (`মালিকানা হস্তান্তর সনদ` — A4 Portrait):** Unlocked only when `LeaseAccount.ownershipStatus === 'TRANSFERRED_TO_MEMBER'`, certifying that $100\%$ of lease rentals and buyout fees for the specified asset (`serialOrChassisNo`, `registrationNo`) have been settled.
4. **Official Defaulter Notice Letter (`তাগিদ পত্র` — A4 Portrait in Formal Bengali):** Auto-generated for accounts with `consecutiveMissedCount >= 3`, addressed to the member (with CC to their Guarantors) detailing the exact overdue principal, accrued interest, and fines, requesting settlement within $15\text{ days}$.