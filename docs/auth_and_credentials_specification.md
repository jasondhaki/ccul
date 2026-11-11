# 03 — Authentication, RBAC, Scope Isolation & Credentials Vault Specification
## Christian Mitobayee Co-operative Credit Union Ltd. (CMCCUL)

> **Claude Code Context Directive:**
> Load this specification file whenever building or modifying Auth.js (NextAuth v5) configuration, route middleware, server action permission guards, Field Officer row-level data isolation, the AES-256-GCM Access Credentials Vault (`src/lib/crypto.ts`), or the immutable audit logging service (`src/lib/audit.ts`).

---

## 1. Authentication & Session Architecture

### 1.1 Auth.js (NextAuth v5) & Credential Security
1. **Authentication Provider:** Auth.js v5 (`next-auth@beta`) configured with the `Credentials` provider authenticating against the `User` table (`username` or `email` + password).
2. **Password & PIN Hashing:**
   * User login passwords (`passwordHash`) must be hashed using `bcryptjs` with a minimum cost factor of $12$ rounds (`await bcrypt.hash(plainPassword, 12)`).
   * High-privilege users (`SUPER_ADMIN`, `MANAGER`) also configure a 6-digit numeric Security PIN (`pinHash`), hashed via `bcrypt` ($12$ rounds), required for revealing secrets in the Credential Vault, reversing posted receipts, and approving high-value disbursements.
3. **Session Strategy & Instant Revocation (`tokenVersion`):**
   * Sessions use encrypted `HttpOnly`, `Secure`, `SameSite=Lax` JWT cookies with an $8\text{-hour}$ operational expiry (matching a standard cooperative workday).
   * Every JWT payload embeds `{ userId, username, role, assignedAreaId, preferredLanguage, tokenVersion }`.
   * **Instant Session Invalidation Rule:** On every authenticated Server Action or API request, the auth guard compares `session.user.tokenVersion` against `User.tokenVersion` (and verifies `User.status === 'ACTIVE'`). If a staff member's status is changed to `SUSPENDED` or `TERMINATED`, incrementing `tokenVersion` immediately invalidates their active session across all devices without waiting for cookie expiration.

---

## 2. Role-Based Access Control (RBAC) Matrix

CMCCUL enforces six distinct roles combining back-office counter operations, field collection, management oversight, and committee auditing:

1. **`SUPER_ADMIN` (President / General Secretary / IT Custodian):** Full system authority; approves high-value loans/leases; manages staff accounts and system settings; full CRUD and reveal access on the Credential Vault; executes ledger reversals and year-end closing.
2. **`MANAGER` (Office Manager):** Operational head; approves loans/leases up to committee threshold; reconciles and posts Field Officer daily collection batches; runs bi-annual savings interest calculation; reverses erroneous receipts with mandatory reason; views only Manager-permitted credentials in the Vault.
3. **`ACCOUNTANT` (Senior Accountant):** Back-office accounting; enrolls members; processes 15-code Daily Collection Receipts and Payment Vouchers (withdrawals, expenses, maturity payouts); drafts loan/lease schedules; generates all financial statements (Cash Book, Trial Balance, Income-Expense, Balance Sheet).
4. **`TELLER` (Counter Teller):** Front-desk cashier; processes 15-code Daily Collection Receipts (`রশিদ`); views member profiles, balances, and passbooks; views and prints their own Daily Cash Scroll (`দৈনিক স্ক্রল বহি`). Cannot approve loans, issue expense vouchers, or reverse posted receipts.
5. **`FIELD_OFFICER` (*Math Kormi* / Parish Collector):** Mobile field collector; strictly isolated to members assigned to their `assignedOfficerId` or `assignedAreaId`; enters daily field collections into a staging `CollectionBatch` (`OPEN` $\rightarrow$ `SUBMITTED`); **cannot** post directly to the main ledger, edit past entries, view overall Samiti funds, or access the Credential Vault.
6. **`AUDITOR` (Internal Audit Committee / External Auditor):** Strict read-only access to all member ledgers, receipts, vouchers, defaulter lists, financial statements, and `AuditLog` history. Zero mutation permissions (`POST`/`PATCH`/`DELETE` blocked globally).

### 2.1 Explicit Permission Matrix by Module & Action

| System Capability / Action | `SUPER_ADMIN` | `MANAGER` | `ACCOUNTANT` | `TELLER` | `FIELD_OFFICER` | `AUDITOR` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Member Directory & 360° Passbook View** | All Members | All Members | All Members | All Members | **Assigned Area Only** | All (Read-Only) |
| **Member Enrollment & KYC / Nominee Edit** | ✅ | ✅ | ✅ | ❌ | Draft Only | ❌ |
| **15-Code Daily Collection Receipt (Direct Post)** | ✅ | ✅ | ✅ | ✅ | ❌ (Batch Only) | ❌ |
| **Field Collection Staging Batch (`CollectionBatch`)** | ✅ | Verify & Post | View Only | ❌ | **Create & Submit Own** | View Only |
| **Receipt / Voucher Reversal (`POST /reverse`)** | ✅ (PIN) | ✅ (PIN) | ❌ | ❌ | ❌ | ❌ |
| **Payment Vouchers (Withdrawals & Office Expenses)** | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Specimen Signature Popup Verification** | ✅ | ✅ | ✅ | ✅ | ❌ | View Only |
| **Open MSS / CESS / FDR Accounts** | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Draft Loan / Lease Application & Guarantors** | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Approve & Disburse Loan / Lease Contract** | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Bi-Annual Savings Interest Batch Posting** | ✅ | ✅ | Preview Only | ❌ | ❌ | View Only |
| **Financial Reports (Trial Balance, Balance Sheet)** | ✅ | ✅ | ✅ | Own Scroll Only | ❌ | ✅ (Read-Only) |
| **Year-End Financial Closing Wizard** | ✅ (PIN) | ❌ | ❌ | ❌ | ❌ | View Only |
| **Credential Vault — List Metadata (Masked)** | ✅ (All) | ✅ (Permitted) | ❌ | ❌ | ❌ | ❌ |
| **Credential Vault — Reveal Secret (`POST /reveal`)** | ✅ (PIN/Pass) | ✅ (If Allowed + PIN) | ❌ | ❌ | ❌ | ❌ |
| **Credential Vault — Create / Rotate / Delete** | ✅ (PIN) | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Manage Staff Users, Roles & System Settings** | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **View System Audit Logs (`AuditLog`)** | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ (Read-Only) |

---

## 3. Server-Side Scope & Row-Level Isolation Rules

**Golden Security Law:** Never trust client-supplied query parameters (`?officerId=...` or `?areaId=...`) to enforce data isolation. Every database query in Server Components, Server Actions, and Route Handlers must pass through the server-side scope builder in `src/lib/rbac.ts`.

### 3.1 Field Officer & Teller Query Isolation (`src/lib/rbac.ts`)
```typescript
import { Prisma, Role } from '@prisma/client';
import { SessionUser } from '@/types/auth';

export class ForbiddenError extends Error {
   statusCode = 403;
  constructor(message = 'You do not have permission to perform this action.') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

/**
 * Enforces role check and throws 403 Forbidden if user role is not in allowedRoles.
 */
export function requireRole(user: SessionUser | undefined, allowedRoles: Role[]): SessionUser {
  if (!user || user.status !== 'ACTIVE') {
    throw new ForbiddenError('Account is inactive or session has expired.');
  }
  if (!allowedRoles.includes(user.role)) {
    throw new ForbiddenError(`Role ${user.role} is not authorized for this operation.`);
  }
  return user;
}

/**
 * Automatically scopes Member queries so a FIELD_OFFICER can ONLY see members
 * assigned to their officerId or assignedAreaId.
 */
export function buildMemberScopeWhere(user: SessionUser): Prisma.MemberWhereInput {
  if (user.role === Role.FIELD_OFFICER) {
    const orConditions: Prisma.MemberWhereInput[] = [{ assignedOfficerId: user.id }];
    if (user.assignedAreaId) {
      orConditions.push({ areaId: user.assignedAreaId });
    }
    return { OR: orConditions };
  }
  // Back-office roles (SUPER_ADMIN, MANAGER, ACCOUNTANT, TELLER, AUDITOR) can search all members
  return {};
}

/**
 * Scopes Daily Collection Scroll queries:
 * - TELLER sees only their own collected receipts unless granted full scroll view
 * - FIELD_OFFICER sees only their own CollectionBatch records
 */
export function buildReceiptScopeWhere(user: SessionUser): Prisma.CollectionReceiptWhereInput {
  if (user.role === Role.TELLER) {
    return { collectorId: user.id };
  }
  if (user.role === Role.FIELD_OFFICER) {
    return { collectorId: user.id };
  }
  return {};
}
```

### 3.2 Closed Fiscal Period Guard
Before executing any financial write (`CollectionReceipt`, `PaymentVoucher`, `JournalEntry`), the backend service must check `SystemSetting.closedThroughDate`:
$$\text{If } \text{TransactionDate} \le \text{SystemSetting.closedThroughDate} \implies \text{Reject with HTTP 422 ("Fiscal period is locked")}$$

### 3.3 Mandatory Specimen Signature Verification on Withdrawals
Whenever an `ACCOUNTANT`, `MANAGER`, or `SUPER_ADMIN` initiates a cash outflow against a member account (`SAVINGS_WITHDRAWAL`, `SHARE_REFUND`, `TERM_MATURITY_PAYOUT`, `FDR_ENCASHMENT`):
1. The UI must display a mandatory modal showing the member's high-resolution `photoUrl` and `signatureUrl` (`নমুনা স্বাক্ষর`).
2. The payload to `POST /api/vouchers` must include `signatureVerified: true`, which is recorded in the `AuditLog` metadata for that voucher.

---

## 4. Access Credentials Vault Security Architecture

CMCCUL maintains sensitive operational credentials (corporate bank portals, bKash/Nagad merchant accounts, SSL Wireless / MimSMS gateway keys, domain/hosting logins, and Department of Cooperatives government portal credentials). These are stored in the `CredentialVault` table.

### 4.1 Cryptographic Standard (`src/lib/crypto.ts`)
* **Algorithm:** `aes-256-gcm` (Authenticated Encryption with Associated Data — AEAD) via Node.js native `node:crypto`.
* **Master Key Storage:** A $256\text{-bit}$ ($32\text{-byte}$, encoded as $64$ hexadecimal characters) master key stored strictly in the server-side environment variable `VAULT_MASTER_KEY`.
* **Initialization Vector (`iv`):** A fresh cryptographically random $12\text{-byte}$ ($96\text{-bit}$) IV generated via `crypto.randomBytes(12)` for every single encryption or rotation operation. Never reuse an IV.
* **Authentication Tag (`authTag`):** A $16\text{-byte}$ ($128\text{-bit}$) GCM integrity tag verified during decryption to detect any database tampering.

```typescript
// src/lib/crypto.ts
import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;

function getMasterKeyBuffer(): Buffer {
  const hexKey = process.env.VAULT_MASTER_KEY;
  if (!hexKey || hexKey.length !== 64) {
    throw new Error(
      'CRITICAL_SECURITY_ERROR: VAULT_MASTER_KEY must be a 64-character hex string (32 bytes).'
    );
  }
  return Buffer.from(hexKey, 'hex');
}

export interface EncryptedPayload {
  encryptedSecret: string; // Hex-encoded ciphertext
  iv: string;              // Hex-encoded 12-byte IV
  authTag: string;         // Hex-encoded 16-byte GCM auth tag
}

export function encryptVaultSecret(plaintextSecret: string): EncryptedPayload {
  const key = getMasterKeyBuffer();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(plaintextSecret, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return {
    encryptedSecret: encrypted,
    iv: iv.toString('hex'),
    authTag,
  };
}

export function decryptVaultSecret(payload: EncryptedPayload): string {
  const key = getMasterKeyBuffer();
  const iv = Buffer.from(payload.iv, 'hex');
  const authTag = Buffer.from(payload.authTag, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(payload.encryptedSecret, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}
```

### 4.2 Zero-Plaintext List Queries (`GET /api/credentials`)
* List endpoints must **never** select or return `encryptedSecret`, `iv`, or `authTag` to the client, nor decrypt secrets in bulk.
* Role filter:
  * `SUPER_ADMIN` sees all vault items.
  * `MANAGER` sees only rows where `allowedRoles` contains `MANAGER`.
  * All other roles receive `403 Forbidden`.
* Response shape per item:
  ```json
  {
    "id": " clx987...",
    "title": "Dutch-Bangla Bank Corporate Portal",
    "category": "BANKING",
    "serviceUrl": "https://corp.dutchbanglabank.com",
    "usernameOrId": "CMCCUL-DHAKA-1207",
    "maskedSecret": "••••••••••••",
    "recoveryPhoneOrEmail": "01731402777",
    "allowedRoles": ["SUPER_ADMIN", "MANAGER"],
    "lastRotatedAt": "11-11-2026"
  }
  ```

### 4.3 Explicit Step-Up Reveal Endpoint (`POST /api/credentials/[id]/reveal`)
Revealing a single credential requires a strict 4-step synchronous pipeline:
1. **Role & Ownership Verification:** Confirm the authenticated user is `SUPER_ADMIN` or their role is present in the target credential's `allowedRoles` array.
2. **Step-Up Re-Authentication:** The request body must supply `{ pinOrPassword: string, reason?: string }`. The server verifies `pinOrPassword` against the user's `pinHash` (or `passwordHash` via `bcrypt.compare`). If invalid, log a `CREDENTIAL_REVEAL_FAILED` audit event and return `401 Unauthorized`.
3. **Synchronous Audit Log Write:** Before returning the decrypted secret, insert an immutable row into `AuditLog` inside a database transaction:
   * `action`: `"CREDENTIAL_REVEALED"`
   * `entityType`: `"CredentialVault"`
   * `entityId`: `credential.id`
   * `afterData`: `{ title: credential.title, category: credential.category, revealedBy: user.username }` (Never log the plaintext secret in `AuditLog`!).
4. **Short-Lived Plaintext Response:** Decrypt the secret in memory using `decryptVaultSecret()` and return `{ secret: plaintext }` with response headers `Cache-Control: no-store, no-cache, must-revalidate, private`. The frontend UI automatically re-masks the secret after $30\text{ seconds}$.

---

## 5. Staff Lifecycle & Atomic Portfolio Reassignment

Field Officers and Tellers rotate periodically. When a `SUPER_ADMIN` suspends or terminates a staff account (`PATCH /api/staff/[id]/status`), the system executes an atomic transaction:

```typescript
// Atomic Staff Suspension / Termination & Portfolio Reassignment
await prisma.$transaction(async (tx) => {
  // 1. Update status and increment tokenVersion to immediately kill active JWT sessions
  const updatedStaff = await tx.user.update({
    where: { id: targetStaffId },
    data: {
      status: newStatus, // 'SUSPENDED' | 'TERMINATED'
      tokenVersion: { increment: 1 },
    },
  });

  // 2. If staff was a FIELD_OFFICER with assigned members, reassign portfolio
  if (updatedStaff.role === 'FIELD_OFFICER' && replacementOfficerId) {
    await tx.member.updateMany({
      where: { assignedOfficerId: targetStaffId },
      data: { assignedOfficerId: replacementOfficerId },
    });
  }

  // 3. Flag any OPEN collection batches of this officer for Manager review
  await tx.collectionBatch.updateMany({
    where: { officerId: targetStaffId, status: 'OPEN' },
    data: {
      status: 'DISCREPANCY',
      discrepancyNotes: `Auto-flagged due to officer status change to ${newStatus}`,
    },
  });

  // 4. Write mandatory AuditLog
  await tx.auditLog.create({
    data: {
      userId: actor.id,
      actorRole: actor.role,
      action: `STAFF_STATUS_${newStatus}`,
      entityType: 'User',
      entityId: targetStaffId,
      beforeData: { status: previousStatus },
      afterData: { status: newStatus, replacementOfficerId },
      ipAddress: requestIp,
      userAgent: requestUserAgent,
    },
  });
});
```

---

## 6. Comprehensive Audit Log Specification (`src/lib/audit.ts`)

### 6.1 Mandatory Audited Events
Every state-mutating operation across the platform must write a record to `AuditLog` within the same Prisma transaction (`tx.auditLog.create`) as the business mutation:

* **Receipts & Vouchers:** `CREATE_RECEIPT`, `REVERSE_RECEIPT`, `CREATE_PAYMENT_VOUCHER`, `REVERSE_PAYMENT_VOUCHER`
* **Field Batches:** `SUBMIT_COLLECTION_BATCH`, `VERIFY_AND_POST_BATCH`, `FLAG_BATCH_DISCREPANCY`
* **Member & KYC:** `CREATE_MEMBER`, `UPDATE_MEMBER_KYC`, `MEMBER_PHONE_UPDATED`, `UPDATE_NOMINEES`, `CHANGE_MEMBER_STATUS`
* **Savings & Schemes:** `OPEN_SAVINGS_ACCOUNT`, `OPEN_TERM_DEPOSIT`, `OPEN_FDR`, `POST_BIANNUAL_SAVINGS_INTEREST`, `ENCASH_FDR_EARLY`
* **Loans, Leases & Liens:** `CREATE_LOAN_APPLICATION`, `LOCK_GUARANTOR_LIEN`, `LOAN_APPROVED`, `LOAN_DISBURSED`, `RELEASE_GUARANTOR_LIEN`, `LEASE_CREATED`, `LEASE_OWNERSHIP_TRANSFERRED`, `LEASE_REPOSSESSED`, `LPPF_CLAIM_SETTLED`
* **Accounting & System:** `MANUAL_JOURNAL_POSTED`, `PENALTY_BATCH_ASSESSED`, `YEAR_END_CLOSING_EXECUTED`, `SYSTEM_SETTINGS_UPDATED`
* **Security & Vault:** `USER_LOGIN_SUCCESS`, `USER_LOGIN_FAILED`, `STAFF_CREATED`, `STAFF_STATUS_SUSPENDED`, `STAFF_STATUS_TERMINATED`, `CREDENTIAL_CREATED`, `CREDENTIAL_ROTATED`, `CREDENTIAL_REVEALED`, `CREDENTIAL_REVEAL_FAILED`

### 6.2 Automatic Secret Redaction in Audit Snapshots
The helper `sanitizeForAudit(data)` in `src/lib/audit.ts` recursively strips sensitive keys before serializing `beforeData` and `afterData` to `JSONB`:
* **Forbidden Keys (Replaced with `"[REDACTED]"`):** `password`, `passwordHash`, `pin`, `pinHash`, `secret`, `encryptedSecret`, `iv`, `authTag`, `VAULT_MASTER_KEY`.