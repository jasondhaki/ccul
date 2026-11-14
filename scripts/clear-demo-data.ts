/**
 * Wipe the demo/sample members and every transaction, keeping the system's setup, so real data can start fresh.
 *   npm run db:clear-demo -- --yes-delete-all-members
 *
 * KEEPS: staff users, areas, chart of accounts (balances reset to 0), holidays, scheme products,
 *        system settings (closed-period lock removed), credential vault, audit log.
 * CLEARS: every other table (members, nominees, all accounts, receipts, vouchers, journals, sub-ledgers,
 *         loans, leases, schemes, batches, SMS log, penalty log, interest postings) and uploaded member files.
 * An encrypted backup is taken first, so the wipe can be undone with scripts/backup-db.ts --decrypt + pg_restore.
 */
import fs from "node:fs";
import path from "node:path";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

const KEEP = new Set(["User", "AreaCenter", "GlAccount", "HolidayCalendar", "SchemeProductConfig", "SystemSetting", "CredentialVault", "AuditLog", "_prisma_migrations"]);

async function main() {
  if (!process.argv.includes("--yes-delete-all-members")) {
    console.error("This permanently deletes ALL members and transactions (a backup is taken first).\nRun again with: npm run db:clear-demo -- --yes-delete-all-members");
    process.exit(1);
  }
  const { prisma } = await import("../src/lib/db");
  const { createEncryptedBackup } = await import("../src/lib/backup");

  const backup = await createEncryptedBackup();
  console.info(`Backup taken first: ${backup.file}`);

  const tables = (await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)
    .map((t) => t.tablename)
    .filter((t) => !KEEP.has(t));
  const members = await prisma.member.count();
  const admin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!admin) throw new Error("No Super Admin user exists to record the wipe against.");

  await prisma.$transaction(async (tx) => {
    // TRUNCATE does not fire the row-level append-only triggers, which only guard DELETE/UPDATE in normal operation.
    await tx.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
    await tx.glAccount.updateMany({ data: { currentBalance: "0.00" } });
    await tx.systemSetting.updateMany({ data: { closedThroughDate: null } });
    await tx.auditLog.create({ data: { userId: admin.id, actorRole: "SUPER_ADMIN", action: "DEMO_DATA_CLEARED", entityType: "System", entityId: "default", afterData: { membersRemoved: members, tablesCleared: tables, backup: path.basename(backup.file) } } });
  });

  const uploads = path.resolve(process.env.LOCAL_UPLOAD_DIR ?? "./uploads");
  for (const dir of ["members", "kyc"]) fs.rmSync(path.join(uploads, dir), { recursive: true, force: true });

  console.info(`Cleared ${members} members and ${tables.length} tables. Staff, areas, chart of accounts, settings and the audit log were kept.`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
