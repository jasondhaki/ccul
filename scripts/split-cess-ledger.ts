/**
 * One-off (safe to re-run): give CESS its own ledger heads (change #8).
 *   npx tsx scripts/split-cess-ledger.ts
 *
 * 1. Adds GL 2035 (CESS liability) and 5025 (CESS interest & bonus expense) and refreshes head names.
 * 2. Moves whatever CESS money is still sitting in 2030 / 5020 (journal lines tagged with a CESS account
 *    number) to 2035 / 5025 with ONE balanced reclass journal dated today. Nothing is deleted or edited.
 * Running it again finds nothing left to move and posts nothing.
 */
import fs from "node:fs";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { CHART_OF_ACCOUNTS } = await import("../src/lib/chart-of-accounts");
  const { beginPosting, postJournalEntryInsideTx } = await import("../src/modules/ledger/service");
  const { writeAudit } = await import("../src/lib/audit");
  const { businessToday } = await import("../src/lib/interest-calculator");
  const { money } = await import("../src/lib/money");

  for (const a of CHART_OF_ACCOUNTS) {
    await prisma.glAccount.upsert({ where: { code: a.code }, update: { nameEn: a.nameEn, nameBn: a.nameBn }, create: a });
  }

  const admin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true, role: true } });
  if (!admin) throw new Error("No Super Admin user exists to record the reclass against.");
  const cess = await prisma.termDepositAccount.findMany({ where: { schemeType: "CHILD_EDUCATION_SAVINGS" }, select: { accountNumber: true, memberId: true } });
  const memberOf = new Map(cess.map((c) => [c.accountNumber, c.memberId]));

  const sums = await prisma.journalLine.groupBy({
    by: ["glAccountCode", "subAccountNo"],
    where: { glAccountCode: { in: ["2030", "5020"] }, subAccountNo: { in: [...memberOf.keys()] } },
    _sum: { debit: true, credit: true },
  });
  // Liability 2030: net credit moves to 2035. Expense 5020: net debit moves to 5025. Negative nets move the other way.
  const lines: { glAccountCode: string; debit?: string; credit?: string; memberId: string; subAccountNo: string; lineNarration: string }[] = [];
  for (const r of sums) {
    const acc = r.subAccountNo!;
    const memberId = memberOf.get(acc)!;
    const dr = money(r._sum.debit ?? 0);
    const cr = money(r._sum.credit ?? 0);
    const [from, to, net] = r.glAccountCode === "2030" ? ["2030", "2035", cr.minus(dr)] : ["5025", "5020", dr.minus(cr)];
    if (net.isZero()) continue;
    // For 2030: Dr 2030 / Cr 2035 by net. For 5020: Dr 5025 / Cr 5020 by net. (from = debited head, to = credited head)
    const [debitHead, creditHead, amt] = net.isPos() ? [from, to, net] : [to, from, net.neg()];
    const narration = "CESS moved to its own ledger head";
    lines.push({ glAccountCode: debitHead, debit: amt.toFixed(2), memberId, subAccountNo: acc, lineNarration: narration });
    lines.push({ glAccountCode: creditHead, credit: amt.toFixed(2), memberId, subAccountNo: acc, lineNarration: narration });
  }
  if (lines.length === 0) {
    console.info("Nothing to move: CESS is already on its own ledger heads (2035 / 5025).");
    return prisma.$disconnect();
  }

  const today = businessToday();
  const entry = await prisma.$transaction(async (tx) => {
    await beginPosting(tx, today);
    const jv = await postJournalEntryInsideTx(tx, {
      entryDate: today,
      referenceType: "MANUAL_JV",
      referenceId: "CESS_LEDGER_SPLIT",
      narration: "Reclass: CESS balances moved from 2030/5020 (shared with DPS) to 2035/5025",
      createdById: admin.id,
      lines,
    });
    await writeAudit(tx, {
      actor: { id: admin.id, role: admin.role },
      action: "CESS_LEDGER_SPLIT",
      entityType: "JournalEntry",
      entityId: jv.id,
      after: { entryNumber: jv.entryNumber, lines: lines.length },
    });
    return jv;
  });
  console.info(`Posted ${entry.entryNumber}: ${lines.length / 2} CESS balances moved to 2035 / 5025.`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
