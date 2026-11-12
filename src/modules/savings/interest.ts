/**
 * General Savings bi-annual interest (docs/domain_and_financial_rules.md §6.1):
 * I = round( Σ_m min_{d∈[5,T_m]} B(d) × r/12 , 2 ), posted June 30 (JAN_JUN) / December 31 (JUL_DEC).
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { businessToday, halfYearSavingsInterest, utcDate, type HalfYearPeriod } from "@/lib/interest-calculator";
import { money, sum, toDbMoney } from "@/lib/money";
import { HttpError } from "@/lib/rbac";
import { applySavingsDailyDelta, beginPosting, lockAccountForUpdate, postJournalEntryInsideTx, postSubLedgerTx } from "@/modules/ledger/service";
import type { SessionUser } from "@/types/auth";

export const INTEREST_PREVIEW_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT"] as const;
export const INTEREST_POST_ROLES = ["SUPER_ADMIN", "MANAGER"] as const;

export const biannualInterestSchema = z.object({
  mode: z.enum(["PREVIEW", "POST"]),
  year: z.number().int().min(2000).max(2100),
  period: z.enum(["JAN_JUN", "JUL_DEC"]),
});
export type BiannualInterestInput = z.infer<typeof biannualInterestSchema>;

export function periodBounds(year: number, period: HalfYearPeriod) {
  return period === "JAN_JUN" ? { start: utcDate(year, 1, 1), end: utcDate(year, 6, 30) } : { start: utcDate(year, 7, 1), end: utcDate(year, 12, 31) };
}

export interface InterestRow {
  savingsAccountId: string;
  accountNumber: string;
  memberId: string;
  memberNumber: string;
  memberNameEn: string;
  memberNameBn: string;
  rate: string;
  months: { month: number; minimumBalance: string }[];
  qualifyingMonths: Record<string, string>;
  interest: string;
  alreadyPosted: boolean;
}

/** Computes every eligible account's interest for the half-year from SavingsDailyBalance (no writes). */
async function compute(db: Prisma.TransactionClient | typeof prisma, year: number, period: HalfYearPeriod): Promise<InterestRow[]> {
  const { start, end } = periodBounds(year, period);
  const accounts = await db.savingsAccount.findMany({
    where: { openedDate: { lte: end }, OR: [{ closedDate: null }, { closedDate: { gt: end } }] },
    orderBy: { accountNumber: "asc" },
    select: {
      id: true, accountNumber: true, interestRate: true, memberId: true,
      member: { select: { memberNumber: true, fullNameEn: true, fullNameBn: true } },
      interestPostings: { where: { fiscalYear: year, halfYearPeriod: period }, select: { id: true } },
    },
  });
  if (accounts.length === 0) return [];
  const ids = accounts.map((a) => a.id);
  const [openings, snapshots] = await Promise.all([
    // Latest closing balance before the half-year, per account.
    db.$queryRaw<{ savingsAccountId: string; closingBalance: Prisma.Decimal }[]>`
      SELECT DISTINCT ON ("savingsAccountId") "savingsAccountId", "closingBalance"
      FROM "SavingsDailyBalance"
      WHERE "savingsAccountId" IN (${Prisma.join(ids)}) AND "balanceDate" < ${start}
      ORDER BY "savingsAccountId", "balanceDate" DESC`,
    db.savingsDailyBalance.findMany({
      where: { savingsAccountId: { in: ids }, balanceDate: { gte: start, lte: end } },
      select: { savingsAccountId: true, balanceDate: true, closingBalance: true },
    }),
  ]);
  const openingBy = new Map(openings.map((o) => [o.savingsAccountId, o.closingBalance]));
  const snapsBy = new Map<string, { date: Date; closingBalance: Prisma.Decimal }[]>();
  for (const s of snapshots) {
    const list = snapsBy.get(s.savingsAccountId) ?? [];
    list.push({ date: s.balanceDate, closingBalance: s.closingBalance });
    snapsBy.set(s.savingsAccountId, list);
  }

  return accounts.map((a) => {
    const r = halfYearSavingsInterest({ year, period, openingBalance: openingBy.get(a.id) ?? 0, snapshots: snapsBy.get(a.id) ?? [], annualRatePercent: a.interestRate });
    return {
      savingsAccountId: a.id,
      accountNumber: a.accountNumber,
      memberId: a.memberId,
      memberNumber: a.member.memberNumber,
      memberNameEn: a.member.fullNameEn,
      memberNameBn: a.member.fullNameBn,
      rate: money(a.interestRate).toFixed(2),
      months: r.months.map((m) => ({ month: m.month, minimumBalance: m.minimumBalance.toFixed(2) })),
      qualifyingMonths: r.qualifyingMonths,
      interest: r.interestAmount.toFixed(2),
      alreadyPosted: a.interestPostings.length > 0,
    };
  });
}

export async function previewBiannualInterest(year: number, period: HalfYearPeriod) {
  const { end } = periodBounds(year, period);
  const rows = await compute(prisma, year, period);
  const due = rows.filter((r) => !r.alreadyPosted);
  return {
    mode: "PREVIEW" as const, year, period, postingDate: end.toISOString().slice(0, 10), complete: businessToday() > end, rows,
    totalInterest: sum(due.map((r) => r.interest)).toFixed(2), postable: due.filter((r) => money(r.interest).gt(0)).length,
  };
}

export async function runBiannualInterest(user: SessionUser, input: BiannualInterestInput, meta: { ipAddress?: string | null; userAgent?: string | null } = {}) {
  const { end } = periodBounds(input.year, input.period);
  const complete = businessToday() > end;

  if (input.mode === "PREVIEW") return previewBiannualInterest(input.year, input.period);

  if (!(INTEREST_POST_ROLES as readonly string[]).includes(user.role)) throw new HttpError(403, "FORBIDDEN", "Only a Manager or Super Admin can post interest.");
  if (!complete) throw new HttpError(422, "PERIOD_NOT_COMPLETE", `Interest for ${input.period} ${input.year} can be posted after ${end.toISOString().slice(0, 10)}.`);

  return prisma.$transaction(
    async (tx) => {
      await beginPosting(tx, end);
      // Recompute inside the transaction so concurrent postings/deposits cannot slip through.
      const rows = (await compute(tx, input.year, input.period)).filter((r) => !r.alreadyPosted && money(r.interest).gt(0));
      if (rows.length === 0) throw new HttpError(409, "NOTHING_TO_POST", "Interest for this half-year is already posted (or every account earned 0.00).");
      const total = sum(rows.map((r) => r.interest));
      const voucherNo = `INT-${input.period}-${input.year}`;
      const journal = await postJournalEntryInsideTx(tx, {
        entryDate: end,
        referenceType: "BIANNUAL_INTEREST",
        referenceId: voucherNo,
        narration: `General savings bi-annual interest ${input.period} ${input.year} (${rows.length} accounts)`,
        createdById: user.id,
        lines: [
          { glAccountCode: "5010", debit: total, lineNarration: voucherNo },
          ...rows.map((r) => ({ glAccountCode: "2020", credit: r.interest, memberId: r.memberId, subAccountNo: r.accountNumber })),
        ],
      });
      for (const r of [...rows].sort((a, b) => a.savingsAccountId.localeCompare(b.savingsAccountId))) {
        await lockAccountForUpdate(tx, "SavingsAccount", r.savingsAccountId);
        const acc = await tx.savingsAccount.findUniqueOrThrow({ where: { id: r.savingsAccountId }, select: { currentBalance: true } });
        const interest = money(r.interest);
        const balance = money(acc.currentBalance).plus(interest);
        await tx.savingsAccount.update({ where: { id: r.savingsAccountId }, data: { currentBalance: toDbMoney(balance) } });
        await applySavingsDailyDelta(tx, r.savingsAccountId, end, interest, balance);
        await tx.savingsInterestPosting.create({
          data: {
            savingsAccountId: r.savingsAccountId, fiscalYear: input.year, halfYearPeriod: input.period, qualifyingMonths: r.qualifyingMonths,
            annualRateUsed: r.rate, interestAmount: toDbMoney(interest), postedById: user.id, journalEntryId: journal.id,
          },
        });
        await postSubLedgerTx(tx, {
          voucherNo, transactionType: "SAVINGS_INTEREST_CREDIT", memberId: r.memberId, referenceAccountType: "SAVINGS", referenceAccountId: r.savingsAccountId,
          referenceAccountNo: r.accountNumber, creditAmount: interest, balanceAfter: balance, collectedOrPreparedBy: user.id, journalEntryId: journal.id,
          remarks: `Bi-annual interest ${input.period} ${input.year}`,
        });
      }
      await writeAudit(tx, {
        actor: user, action: "BIANNUAL_INTEREST_POSTED", entityType: "JournalEntry", entityId: journal.id,
        after: { year: input.year, period: input.period, accounts: rows.length, total: total.toFixed(2), entryNumber: journal.entryNumber }, ...meta,
      });
      return { mode: input.mode, year: input.year, period: input.period, posted: rows.length, totalInterest: total.toFixed(2), entryNumber: journal.entryNumber };
    },
    { timeout: 120_000 },
  );
}

