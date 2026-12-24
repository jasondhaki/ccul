# CMCCUL Core Banking

Core banking and samiti management for Christian Mitobayee Co-operative Credit Union Ltd. in Dhaka. It replaces paper ledgers and receipt books with one system, in English and Bangla.

## Features

- **Members:** enrolment with nominees, photos and signatures, a full profile and printable ID cards
- **Daily collection:** an on-screen form laid out like the paper receipt, made for fast keyboard entry, with printed receipts
- **Savings:** general savings, DPS, child education savings (CESS) and fixed deposits
- **Loans and leases:** applications, guarantor pledges, repayment schedules and settlement
- **Accounting:** double-entry ledger, daily scroll, vouchers, trial balance and balance sheet
- **Staff access:** six roles from Super Admin to Auditor, with an audit log and an encrypted credentials vault
- **Text messages** to members when money is credited
- **Exports and backups:** Excel exports and encrypted database backups

## How the books stay correct

- Posted entries can't be edited or deleted. Mistakes are fixed with a reversal that records the reason.
- Every entry must balance, and amounts are stored as exact decimals.
- Database triggers enforce these rules, not only the app.

## Tech stack

| Part | Tool |
| --- | --- |
| Framework | Next.js 15, React 19, TypeScript |
| Interface | Tailwind CSS, shadcn/ui, Recharts |
| Database | PostgreSQL 16, Prisma |
| Sign-in | Auth.js |
| Documents | React PDF, ExcelJS |
| Testing | Vitest, Playwright |

## Getting started

You need a recent version of Node.js and Docker.

```bash
git clone https://github.com/jasondhaki/ccul.git
cd ccul
npm install
docker compose up -d
```

Copy `.env.example` to `.env` and replace `AUTH_SECRET` and `VAULT_MASTER_KEY` with your own values. The file shows how to create them. Then:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Open `http://localhost:3000`. The seed adds sample members and staff accounts, so change those passwords before real use.

**Keep `VAULT_MASTER_KEY` safe.** Without it, saved credentials can't be read again.

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests |
| `npm run typecheck` | Check types |
| `npm run backup` | Encrypted database backup |
| `npm run db:clear-demo` | Explains how to clear all member data before going live. It deletes only when given an extra confirmation flag. |

## Running on the office PC

`scripts/start-server.ps1` starts the app on Windows, and `scripts/install-autostart.ps1` makes that happen at every login. After changing the code, run `npm run build` and restart the task.

## Documentation

- [Change log](docs/change-log.md)
- [Owner decisions](docs/owner-decisions.md)
- [Financial rules](docs/domain_and_financial_rules.md)
- [Database and ledger](docs/database_and_ledger_schema.md)
- [Implementation plan](docs/implementation_plan.md)
