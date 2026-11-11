# 06 — System Architecture, Tech Stack & Infrastructure Specification

## Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)

> **Claude Code Context Directive:**
> Load this specification file during initial project scaffolding, `package.json` dependency installation, environment variable validation (`src/env.ts`), directory creation, Bangladeshi SMS/Email gateway integration, file upload handling, or database backup and Excel export implementation.

---

## 1. Locked Technology Stack & Dependency Guardrails

### 1.1 Core Stack & Pinned Library Matrix

| Layer | Locked Technology / Package | Version Target | Purpose in CMCCUL System |
| :--- | :--- | :--- | :--- |
| **Framework** | `next` (App Router, Server Actions, Route Handlers) | `^15.1.0` | Full-stack React framework with SSR and API routes |
| **Language** | `typescript` (`strict: true`, `noUncheckedIndexedAccess: true`) | `^5.7.0` | End-to-end compile-time type safety |
| **Database** | PostgreSQL (`postgres:16-alpine`) | `16.x` | ACID-compliant relational ledger storage |
| **ORM** | `prisma` & `@prisma/client` | `^6.2.0` | Type-safe schema, migrations, and `$transaction` boundaries |
| **Financial Math** | `decimal.js` | `^10.4.3` | Exact arbitrary-precision BDT/Poisha arithmetic |
| **Authentication** | `next-auth` (Auth.js v5) + `bcryptjs` | `^5.0.0-beta.25` | Session management, RBAC, and PIN/Password hashing |
| **Validation** | `zod` + `@hookform/resolvers` | `^3.24.0` | Shared client/server schema validation |
| **Forms & Client State** | `react-hook-form` + `@tanstack/react-query` | `^7.54.0` / `^5.62.0` | High-speed 15-code receipt form & server cache sync |
| **UI & Styling** | `tailwindcss` + `shadcn/ui` (Radix UI) + `lucide-react` | `^3.4.17` | Accessible back-office & mobile field UI components |
| **Typography** | `next/font/google` (`Inter` + `Noto_Sans_Bengali`) | Built-in | High-legibility bilingual EN/BN and tabular numeral rendering |
| **Analytics Charts** | `recharts` | `^2.15.0` | Daily, Weekly, Monthly, Quarterly, and Yearly cashflow charts |
| **PDF & Excel Export** | `@react-pdf/renderer` + `exceljs` | `^4.1.0` / `^4.4.0` | Downloadable statements, certificates, and `.xlsx` ledger dumps |
| **QR Code Generation** | `qrcode.react` | `^4.2.0` | High-density QR code on the back of CR80 Member ID Cards |
| **Background Cron** | `node-cron` | `^3.0.3` | EOD balance snapshots, 11th of month fines, and bi-annual interest |
| **Email Transport** | `nodemailer` | `^6.9.16` | Defaulter notices and monthly statement emails |
| **Testing** | `vitest` + `@playwright/test` | `^2.1.8` | 100% unit test coverage on financial math & E2E receipt flows |

### 1.2 Forbidden Redundant Libraries (Strict Guardrail)

To prevent bundle bloat and architectural drift, Claude Code **must never** install or import:
* **Alternative ORMs:** Do not install `drizzle-orm`, `typeorm`, `sequelize`, or `knex`. Use Prisma exclusively.
* **Alternative UI Kits:** Do not install `@mui/material`, `antd`, `@chakra-ui/react`, or `bootstrap`. Use Tailwind CSS + `shadcn/ui` exclusively.
* **Alternative State Managers:** Do not install `redux`, `@reduxjs/toolkit`, `mobx`, or `recoil`. Use React Server Components, `TanStack Query`, and `React Context` (for `LanguageProvider`).
* **Floating-Point Currency Helpers:** Never use native `Number.prototype.toFixed()` for accounting math; route all money operations through `src/lib/money.ts` (`Decimal.js`).

---

## 2. Modular Repository Directory Structure

```text
cmccul-core-banking/
├── CLAUDE.md                                     # Root AI operating manual & guardrails
├── docs/                                         # The 7 modular specification files
│   ├── 01-domain-and-financial-rules.md
│   ├── 02-database-and-ledger-schema.md
│   ├── 03-auth-and-credentials.md
│   ├── 04-workflows-and-api.md
│   ├── 05-ui-ux-and-views.md
│   ├── 06-architecture-and-infra.md
│   └── 07-implementation-plan.md
├── prisma/
│   ├── schema.prisma                             # Production database schema
│   ├── seed.ts                                   # Pre-seeds CMCCUL settings, COA (1010-5090), slabs, sample data
│   └── migrations/
│       └── 0001_immutable_ledger_triggers/       # PostgreSQL BEFORE DELETE / UPDATE triggers
├── locales/
│   ├── en.json                                   # Complete English dictionary (Default)
│   └── bn.json                                   # Complete Bengali dictionary (Secondary)
├── scripts/
│   ├── backup-db.ts                              # Automated pg_dump + gzip + AES-256-GCM backup script
│   └── restore-db.ts                             # Decryption and database restore utility
└── src/
    ├── env.ts                                    # Zod-validated server/client environment variables
    ├── middleware.ts                             # NextAuth session check + role/route group guard
    ├── app/
    │   ├── layout.tsx                            # Root HTML, Inter + Noto Sans Bengali fonts, LanguageProvider
    │   ├── (auth)/
    │   │   └── login/page.tsx                    # Bilingual login screen
    │   ├── (backoffice)/                         # Desktop layout with 7-item left sidebar & global hotkey bar
    │   │   ├── layout.tsx
    │   │   ├── page.tsx                          # Screen 1: Executive Analytics Dashboard (D/W/M/Q/Y)
    │   │   ├── collections/
    │   │   │   ├── new/page.tsx                  # Screen 2: 15-Code Digital Collection Terminal (pp.jpeg mirror)
    │   │   │   ├── scroll/page.tsx               # Daily Cash Scroll Matrix (দৈনিক স্ক্রল বহি)
    │   │   │   └── batches/page.tsx              # Manager Field Batch Reconciliation Desk
    │   │   ├── vouchers/
    │   │   │   ├── page.tsx                      # Payment Vouchers list & filters
    │   │   │   └── new/page.tsx                  # Withdrawals, Disbursements & Office Expenses
    │   │   ├── members/
    │   │   │   ├── page.tsx                      # Searchable Member Directory
    │   │   │   ├── new/page.tsx                  # Member Enrollment + 1-3 Nominees (100% validation)
    │   │   │   └── [id]/
    │   │   │       ├── page.tsx                  # Screen 3: Member 360° Profile & Digital Passbook
    │   │   │       └── id-card/page.tsx          # Printable CR80 Front/Back ID Card view
    │   │   ├── savings/
    │   │   │   ├── page.tsx                      # General Savings, MSS (5/10Y), CESS (14/21Y) & FDR directory
    │   │   │   ├── open-scheme/page.tsx          # MSS / CESS enrollment (with 1d-12y child age guard)
    │   │   │   ├── open-fdr/page.tsx             # FDR opening & Certificate print view
    │   │   │   └── biannual-interest/page.tsx    # June 30 & Dec 31 5th-to-30th Interest Preview & Posting
    │   │   ├── loans/
    │   │   │   ├── page.tsx                      # Active Loans, Asset Leases (Ijara) & Defaulter Watchlist
    │   │   │   ├── apply/page.tsx                # Loan/Lease Application & Guarantor Lien Calculator
    │   │   │   └── [id]/page.tsx                 # Schedule, Early Settlement, LPPF Claim & তাগিদ পত্র print
    │   │   └── accounting/
    │   │       ├── page.tsx                      # Cash Book, Bank Ledger, R&P, Income-Expense, Trial Balance, Balance Sheet
    │   │       ├── journal/page.tsx              # Manual Journal Voucher screen
    │   │       ├── year-end-close/page.tsx       # Statutory Year-End Closing Wizard (15% Reserve, 3% Co-op Dev)
    │   │       ├── credentials-vault/page.tsx    # Screen 5: AES-256-GCM Credential Vault & PIN Reveal
    │   │       ├── audit-logs/page.tsx           # Immutable Audit Trail viewer
    │   │       └── settings/page.tsx             # CMCCUL System Settings, Holiday Calendar & One-Click Backups
    │   ├── (field-mobile)/                       # Mobile-first layout for FIELD_OFFICER (Math Kormi)
    │   │   ├── layout.tsx                        # Thumb-zone 4-tab bottom navigation bar
    │   │   └── field/
    │   │       ├── due-list/page.tsx             # Today's Area/Parish collection due list
    │   │       ├── collect/[memberId]/page.tsx   # 2-Tap Quick Kisti staging modal
    │   │       └── my-batch/page.tsx             # Officer's open batch summary & EOD Submit button
    │   └── api/                                  # REST API Route Handlers (matching docs/04-workflows-and-api.md)
    ├── modules/
    │   ├── members/                              # KYC service, nominee validator, ID card generator
    │   ├── savings/                              # 5th-to-30th min balance engine, MSS/CESS compound calculator, FDR
    │   ├── loans/                                # Flat/Declining schedule generator, guarantor lien locker, LPPF
    │   ├── leases/                               # Ijara asset tracker, rental schedule, ownership transfer certificate
    │   ├── collections/                          # 15-code receipt processor, waterfall allocator, batch reconciler
    │   ├── ledger/                               # Core ACID double-entry engine, row locks, reversal processor
    │   ├── credentials/                          # Vault CRUD, PIN step-up verification, audit logger
    │   └── reports/                              # Financial statement aggregators & Excel/CSV workbook builders
    ├── lib/
    │   ├── db.ts                                 # Singleton PrismaClient instance
    │   ├── money.ts                              # Decimal.js arithmetic & Poisha conversion helpers
    │   ├── formatters.ts                         # Lakh/Crore formatter, DD-MM-YYYY date, BN-to-EN digit normalizer
    │   ├── number-to-words.ts                    # Bilingual Taka-in-Words (EN & টাকা কথায় BN)
    │   ├── interest-calculator.ts                # Pure mathematical functions (100% unit tested)
    │   ├── crypto.ts                             # AES-256-GCM encrypt/decrypt utilities
    │   ├── rbac.ts                               # Role checks & Field Officer row-level scope builders
    │   ├── audit.ts                              # Transactional audit log writer with secret redaction
    │   ├── sms-gateway.ts                        # Bangladeshi Bulk SMS adapter (SSL Wireless / MimSMS / GreenWeb)
    │   └── storage.ts                            # Local encrypted volume + S3/R2 signed-URL document adapter
    └── jobs/
        └── scheduler.ts                          # Cron orchestrator (23:55 snapshot, 11th fines/alerts, Jun/Dec interest)
```

---

## 3. Environment Configuration & Startup Validation (`src/env.ts`)

The application must validate all required environment variables at startup using Zod so missing encryption keys or database URLs fail fast with a clear message:

```typescript
// src/env.ts
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
  NEXTAUTH_URL: z.string().url().default('http://localhost:3000'),

  // 32-byte (64 hex chars) Master Key for Access Credentials Vault & DB Backups
  VAULT_MASTER_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'VAULT_MASTER_KEY must be a 64-character hex string (32 bytes)'),

  // Bangladeshi Bulk SMS Gateway Configuration
  SMS_PROVIDER: z.enum(['SSL_WIRELESS', 'MIMSMS', 'GREENWEB', 'BULKSMSBD', 'CONSOLE_MOCK']).default('CONSOLE_MOCK'),
  SMS_API_URL: z.string().url().optional(),
  SMS_API_KEY: z.string().optional(),
  SMS_SENDER_ID: z.string().default('CMCCUL'),

  // SMTP Email Configuration
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('"CMCCUL Dhaka" <mitobayee@yahoo.com>'),

  // Document & Media Storage ('LOCAL' or 'S3_R2')
  STORAGE_DRIVER: z.enum(['LOCAL', 'S3_R2']).default('LOCAL'),
  LOCAL_UPLOAD_DIR: z.string().default('./uploads'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  // Automated Backup Directory
  BACKUP_STORAGE_DIR: z.string().default('./backups'),
});

export const env = envSchema.parse(process.env);
```

---

## 4. External Service Integrations

### 4.1 Bangladeshi Bulk SMS Gateway Adapter (`src/lib/sms-gateway.ts`)

Local Bangladeshi SMS gateways (SSL Wireless, MimSMS, GreenWeb, BulkSMSBD) require UTF-8/Unicode encoding when sending Bengali script (`বাংলা`) messages and expect 11-digit (`01XXXXXXXXX`) or 13-digit (`8801XXXXXXXXX`) MSISDNs.

```typescript
// src/lib/sms-gateway.ts
import { prisma } from '@/lib/db';
import { env } from '@/env';

export interface SendSmsParams {
  memberId: string;
  recipientPhone: string; // Validated 01[3-9]XXXXXXXX
  messageEn: string;
  messageBn: string;
  preferredLanguage?: 'en' | 'bn';
  triggerReason:
    | 'RECEIPT_CONFIRMATION'
    | 'LOAN_DISBURSED'
    | 'INSTALLMENT_REMINDER'
    | 'DEFAULTER_3_MONTHS'
    | 'GUARANTOR_4_MONTHS';
}

/**
 * Standardized Bilingual SMS Templates for CMCCUL
 */
export const SmsTemplates = {
  receiptConfirmation: (params: {
    nameBn: string;
    receiptNo: string;
    amountBdt: string;
    dateStr: string;
  }) => ({
    bn: `খ্রীষ্টিয়ান মিতব্যয়ী (CMCCUL): প্রিয় ${params.nameBn}, রশিদ নং ${params.receiptNo} মারফত ৳${params.amountBdt} জমা হয়েছে (${params.dateStr})। ধন্যবাদ। ফোন: 01731402777`,
    en: `CMCCUL: Dear Member, BDT ${params.amountBdt} received via Receipt #${params.receiptNo} on ${params.dateStr}. Thank you. Help: 01731402777`,
  }),

  defaulterNotice: (params: {
    nameBn: string;
    nameEn: string;
    memberNo: string;
    accountNo: string;
    missedMonths: number;
    totalDueBdt: string;
  }) => ({
    bn: `প্রিয় সদস্য ${params.nameBn} (সদস্য নং: ${params.memberNo}), খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ-এ আপনার হিসাব নং ${params.accountNo}-এর পরপর ${params.missedMonths} মাসের কিস্তি (মোট ৳${params.totalDueBdt}) বকেয়া রয়েছে। জরিমানা এড়াতে দ্রুত পরিশোধ করুন। যোগাযোগ: 01731402777`,
    en: `Dear Member ${params.nameEn} (ID: ${params.memberNo}), your CMCCUL Account ${params.accountNo} has ${params.missedMonths} consecutive overdue installments (Total Due: BDT ${params.totalDueBdt}). Please settle promptly. Contact: 01731402777`,
  }),
};

export async function dispatchMemberSms(params: SendSmsParams): Promise<void> {
  const settings = await prisma.systemSetting.findUnique({ where: { id: 'default' } });
  if (!settings?.smsNotificationsEnabled) return;

  const normalizedMsisdn = params.recipientPhone.startsWith('88')
    ? params.recipientPhone
    : `88${params.recipientPhone}`;

  const messageBody =
    (params.preferredLanguage ?? 'bn') === 'bn' ? params.messageBn : params.messageEn;

  let deliveryStatus = 'PENDING';
  let providerResponse = '';

  try {
    if (env.SMS_PROVIDER === 'CONSOLE_MOCK' || !env.SMS_API_URL) {
      console.info(`[SMS_MOCK -> ${normalizedMsisdn}] (${params.triggerReason}): ${messageBody}`);
      deliveryStatus = 'SENT';
      providerResponse = 'MOCK_DELIVERED_OK';
    } else {
      // Production HTTP POST to SSL Wireless / MimSMS / BulkSMSBD
      const res = await fetch(env.SMS_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: env.SMS_API_KEY,
          senderid: env.SMS_SENDER_ID,
          type: 'unicode', // Mandatory for Bangla UTF-8 rendering on handsets
          msg: messageBody,
          contacts: normalizedMsisdn,
        }),
      });
      providerResponse = await res.text();
      deliveryStatus = res.ok ? 'SENT' : 'FAILED';
    }
  } catch (err) {
    deliveryStatus = 'FAILED';
    providerResponse = err instanceof Error ? err.message : 'UNKNOWN_SMS_ERROR';
  }

  await prisma.notificationLog.create({
    data: {
      memberId: params.memberId,
      channel: 'SMS',
      recipientAddress: params.recipientPhone,
      messageBody,
      triggerReason: params.triggerReason,
      deliveryStatus,
      providerResponse,
    },
  });
}
```

### 4.2 Secure Document & Biometric Media Storage (`src/lib/storage.ts`)

CMCCUL stores sensitive KYC and contract files:
1. Member Passport Photos (`3.5cm x 4.5cm`)
2. Member Specimen Signatures (`নমুনা স্বাক্ষর`)
3. Child Birth Registration Certificates (`জন্মনিবন্ধন সনদ`) & School Admission Proofs for CESS accounts
4. Signed Guarantor Deeds & Lease Vehicle/Asset Registration Documents

**Security Rules:**
* Never serve KYC documents from an unauthenticated public static folder (`public/`).
* Store files in a private directory (`./uploads/{category}/{year}/{uuid}.{ext}`) or private S3/Cloudflare R2 bucket.
* Serve files exclusively through an authenticated route handler (`GET /api/files/[...path]`) that verifies the user's session and checks `buildMemberScopeWhere(user)` before streaming the file.
* Enforce strict MIME-type and file-size validation:
  * Photos & Signatures: `image/jpeg`, `image/png`, `image/webp` ($\le 2\text{ MB}$).
  * Certificates & Deeds: `application/pdf`, `image/jpeg`, `image/png` ($\le 5\text{ MB}$).

---

## 5. Automated Encrypted Backup & Offline Data Export Strategy

### 5.1 Daily Encrypted PostgreSQL Backup Pipeline (`scripts/backup-db.ts`)

A scheduled job runs daily at `23:59` (and can be triggered on-demand via the **`[💾 Download Encrypted Backup]`** button in `/accounting/settings`):

1. Executes `pg_dump --format=custom --no-owner --no-privileges $DATABASE_URL`.
2. Compresses the stream using `zlib.createGzip()`.
3. Encrypts the compressed archive using **AES-256-GCM** (`VAULT_MASTER_KEY`) producing `cmccul-backup-YYYY-MM-DD.sql.gz.enc`.
4. **Retention Policy:** Automatically prunes local/cloud backup archives to retain:
   * Last $30$ daily backups
   * Last $12$ monthly end-of-month backups (kept for $1$ year)
   * All Year-End Closing snapshots (kept indefinitely)

### 5.2 One-Click Committee Excel (`.xlsx`) & CSV Offline Exports

So the CMCCUL Managing Committee and internal auditors always have a physical/offline record independent of the software, `/accounting/settings` and `/accounting` provide one-click `.xlsx` workbook exports (powered by `exceljs` with formatted Bengali/English headers and tabular number formatting):

1. **Full Member & Share Directory (`CMCCUL-Members-Shares.xlsx`):** Member No, Passbook No, Name (EN/BN), Parish (`মণ্ডলী`), Phone, NID, Share Count, Share Balance, General Savings Balance, and Lien Locked Amount.
2. **Active Savings Schemes & FDR Register (`CMCCUL-MSS-CESS-FDR.xlsx`):** Every active MSS, CESS, and FDR contract with principal deposited, paid installments count, maturity date, and expected maturity payout.
3. **Active Loans, Guarantors & Defaulters Register (`CMCCUL-Loans-Defaulters.xlsx`):** Principal disbursed, outstanding balance, accrued interest, unpaid fines, consecutive missed months, and linked guarantors.
4. **Monthly Daily Scroll & General Ledger Trial Balance (`CMCCUL-Monthly-Ledger-YYYY-MM.xlsx`):** Multi-sheet workbook containing Sheet 1 (Daily Scroll Matrix Codes `01`–`15`), Sheet 2 (Payment Vouchers), Sheet 3 (Trial Balance), Sheet 4 (Income & Expenditure), and Sheet 5 (Balance Sheet).