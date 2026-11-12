/**
 * Background jobs (docs/workflows_and_api_specification.md §6, docs/domain_and_financial_rules.md §8).
 * Every job takes an explicit `asOf` business date, is idempotent, and is safe to re-run manually
 * (e.g. after the server was powered off overnight). Runs are logged to AuditLog as JOB_RUN.
 *
 * Accounting note: fines are recognised as income when COLLECTED (receipt codes 05/06/09 credit
 * 4020/4030/4040). Assessment is therefore a memo accrual — schedule fineAssessed, the account's
 * unpaid-fine bucket, a *_FINE_ASSESSED passbook row and PenaltyAssessmentLog — with no journal
 * entry, so the same fine is never counted as revenue twice.
 */
import { Prisma, type ContractLifecycleStatus, type Role } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { dispatchMemberEmail } from "@/lib/mailer";
import {
  addDays, businessToday, effectiveGraceEndDate, isoDate, loanLateFine, makeHolidayChecker, termDepositLateFine, utcDate, type HalfYearPeriod,
} from "@/lib/interest-calculator";
import { Decimal, money, sum, toDbMoney, ZERO } from "@/lib/money";
import { dispatchMemberSms, SmsTemplates, type DeliveryStatus } from "@/lib/sms-gateway";
import { HttpError } from "@/lib/rbac";
import { beginPosting, lockAccountForUpdate, postSubLedgerTx, type Tx } from "@/modules/ledger/service";
import { previewBiannualInterest } from "@/modules/savings/interest";

export const JOB_KEYS = ["EOD_SAVINGS_SNAPSHOT", "LATE_FEE_ASSESSMENT", "DEFAULTER_DETECTION", "BIANNUAL_INTEREST_DRAFT"] as const;
export type JobKey = (typeof JOB_KEYS)[number];
export const JOB_RUN_ROLES = ["SUPER_ADMIN", "MANAGER"] as const;
export const GUARANTOR_ESCALATION_MONTHS = 4;

/** Non-login actor for scheduled runs (TERMINATED can never sign in or be reactivated). */
export const SYSTEM_USER_ID = "system-scheduler";
export interface JobActor { id: string; role: Role }

export async function getSystemActor(): Promise<JobActor> {
  const u = await prisma.user.upsert({
    where: { id: SYSTEM_USER_ID },
    update: {},
    create: { id: SYSTEM_USER_ID, username: "system.scheduler", passwordHash: "!", fullNameEn: "System Scheduler", fullNameBn: "স্বয়ংক্রিয় শিডিউলার", role: "SUPER_ADMIN", status: "TERMINATED" },
    select: { id: true, role: true },
  });
  return u;
}

async function loadHolidayChecker() {
  const rows = await prisma.holidayCalendar.findMany({ where: { isFriday: false }, select: { holidayDate: true } });
  return makeHolidayChecker(rows.map((r) => r.holidayDate));
}

/** Billing month of `asOf` and its effective (holiday-shifted) last fine-free day. */
async function billingWindow(asOf: Date) {
  const settings = await prisma.systemSetting.findUniqueOrThrow({ where: { id: "default" } });
  const year = asOf.getUTCFullYear();
  const month = asOf.getUTCMonth() + 1;
  const graceEnd = effectiveGraceEndDate(year, month, await loadHolidayChecker(), settings.gracePeriodEndDay);
  return { settings, year, month, monthStart: utcDate(year, month, 1), graceEnd, inGrace: asOf <= graceEnd };
}

// ─────────────────────────────────────────────────────────────────────────────
// Job 1 — EOD SavingsDailyBalance snapshot + missing-day self-healing backfill
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fills every missing (account, day) snapshot from the 1st of yesterday's month through `asOf`.
 * A missing day carries forward the latest earlier snapshot (no posting happened that day, since
 * every savings posting writes its own snapshot); an account with no snapshots on either side
 * has had a constant balance, so currentBalance is used. Existing snapshots are never touched.
 */
export async function snapshotSavingsBalances(asOf: Date) {
  const from = utcDate(addDays(asOf, -1).getUTCFullYear(), addDays(asOf, -1).getUTCMonth() + 1, 1);
  const inserted = await prisma.$executeRaw`
    INSERT INTO "SavingsDailyBalance" ("id", "savingsAccountId", "balanceDate", "closingBalance")
    SELECT gen_random_uuid()::text, a.id, d.day, COALESCE(prior."closingBalance", a."currentBalance")
    FROM "SavingsAccount" a
    CROSS JOIN (SELECT g::date AS day FROM generate_series(${from}::date, ${asOf}::date, interval '1 day') g) d
    LEFT JOIN LATERAL (
      SELECT s."closingBalance" FROM "SavingsDailyBalance" s
      WHERE s."savingsAccountId" = a.id AND s."balanceDate" < d.day
      ORDER BY s."balanceDate" DESC LIMIT 1
    ) prior ON true
    WHERE a.status <> 'CLOSED' AND a."openedDate" <= d.day
      AND (prior."closingBalance" IS NOT NULL
           OR NOT EXISTS (SELECT 1 FROM "SavingsDailyBalance" s2 WHERE s2."savingsAccountId" = a.id AND s2."balanceDate" > d.day))
    ON CONFLICT ("savingsAccountId", "balanceDate") DO NOTHING`;
  return { from: isoDate(from), through: isoDate(asOf), snapshotsInserted: inserted };
}

// ─────────────────────────────────────────────────────────────────────────────
// Job 2 — Late fee assessment (codes 05 / 06 / 09) after the effective grace day
// ─────────────────────────────────────────────────────────────────────────────

const FINEABLE_LOAN: ContractLifecycleStatus[] = ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"];

/** Creates the idempotency row; false when this (account, month, code) was already assessed. */
async function claimAssessment(tx: Tx, accountId: string, accountType: string, year: number, month: number, rowCode: string, amount: Decimal) {
  const existing = await tx.penaltyAssessmentLog.findUnique({ where: { accountId_billingYear_billingMonth_rowCode: { accountId, billingYear: year, billingMonth: month, rowCode } } });
  if (existing) return false;
  await tx.penaltyAssessmentLog.create({ data: { accountId, accountType, billingYear: year, billingMonth: month, rowCode, penaltyAmount: toDbMoney(amount) } });
  return true;
}

const unpaidPastDue = (rows: { isPaid: boolean; status: string; dueDate: Date }[], asOf: Date) =>
  rows.filter((r) => !r.isPaid && r.status !== "WAIVED" && r.dueDate < asOf).length;

export async function assessLateFees(actor: JobActor, asOf: Date) {
  const w = await billingWindow(asOf);
  if (w.inGrace) return { skipped: "GRACE_PERIOD" as const, graceEnd: isoDate(w.graceEnd) };
  const { year, month, settings } = w;
  const voucherNo = `PEN-${year}${String(month).padStart(2, "0")}`;
  const out = { graceEnd: isoDate(w.graceEnd), loans: 0, loanFines: ZERO, termDeposits: 0, termFines: ZERO, shares: 0, shareFines: ZERO };
  const txOpts = { timeout: 30_000 };

  // Code 06 — loans with this month's installment still unpaid after grace.
  const loanIds = await prisma.loanRepaymentSchedule.findMany({
    where: { billingYear: year, billingMonth: month, isPaid: false, status: { not: "WAIVED" }, dueDate: { lte: w.graceEnd }, loanAccount: { lifecycleStatus: { in: FINEABLE_LOAN } } },
    distinct: ["loanAccountId"], select: { loanAccountId: true },
  });
  for (const { loanAccountId: id } of loanIds) {
    const fine = await prisma.$transaction(async (tx) => {
      await beginPosting(tx, asOf);
      await lockAccountForUpdate(tx, "LoanAccount", id);
      const loan = await tx.loanAccount.findUniqueOrThrow({ where: { id }, include: { repaymentSchedule: true } });
      if (!FINEABLE_LOAN.includes(loan.lifecycleStatus)) return null;
      const due = loan.repaymentSchedule.filter((r) => r.billingYear === year && r.billingMonth === month && !r.isPaid && r.status !== "WAIVED" && r.dueDate <= w.graceEnd);
      if (due.length === 0) return null;
      const perRow = due.map((r) => ({ r, fine: loanLateFine({ totalDue: r.totalDue, principalPaid: r.principalPaid, interestPaid: r.interestPaid, fineRatePercent: settings.defaultLoanFineRate }) }));
      const total = sum(perRow.map((x) => x.fine));
      if (!(await claimAssessment(tx, id, "LOAN", year, month, "06", total))) return null;
      for (const { r, fine } of perRow) {
        await tx.loanRepaymentSchedule.update({ where: { id: r.id }, data: { fineAssessed: toDbMoney(money(r.fineAssessed).plus(fine)), ...(r.status === "PENDING" ? { status: "OVERDUE" } : {}) } });
      }
      const missed = unpaidPastDue(loan.repaymentSchedule, asOf);
      const unpaid = money(loan.unpaidLoanFine).plus(total);
      await tx.loanAccount.update({
        where: { id },
        data: { unpaidLoanFine: toDbMoney(unpaid), consecutiveMissedCount: missed, ...(loan.lifecycleStatus === "ACTIVE" && missed > 0 ? { lifecycleStatus: "OVERDUE" } : {}) },
      });
      if (total.gt(0)) {
        await postSubLedgerTx(tx, {
          voucherNo, transactionType: "LOAN_FINE_ASSESSED", memberId: loan.memberId, referenceAccountType: "LOAN", referenceAccountId: id, referenceAccountNo: loan.accountNumber,
          rowCode: "06", debitAmount: total, balanceAfter: unpaid, collectedOrPreparedBy: actor.id, journalEntryId: null,
          remarks: `Late fine ${month}/${year} (${missed} missed)`,
        });
      }
      return total;
    }, txOpts);
    if (fine) { out.loans++; out.loanFines = out.loanFines.plus(fine); }
  }

  // Code 09 — MSS / CESS installments unpaid after grace.
  const tdIds = await prisma.termInstallmentSchedule.findMany({
    where: { billingYear: year, billingMonth: month, isPaid: false, status: { not: "WAIVED" }, dueDate: { lte: w.graceEnd }, termDepositAccount: { status: { in: ["ACTIVE", "DEFAULTER"] } } },
    distinct: ["termDepositAccountId"], select: { termDepositAccountId: true },
  });
  const configs = new Map((await prisma.schemeProductConfig.findMany({ select: { id: true, lateFeePerHundred: true } })).map((c) => [c.id, c.lateFeePerHundred]));
  for (const { termDepositAccountId: id } of tdIds) {
    const fine = await prisma.$transaction(async (tx) => {
      await beginPosting(tx, asOf);
      await lockAccountForUpdate(tx, "TermDepositAccount", id);
      const acc = await tx.termDepositAccount.findUniqueOrThrow({ where: { id }, include: { installmentSchedule: true } });
      if (acc.status !== "ACTIVE" && acc.status !== "DEFAULTER") return null;
      const due = acc.installmentSchedule.filter((r) => r.billingYear === year && r.billingMonth === month && !r.isPaid && r.status !== "WAIVED" && r.dueDate <= w.graceEnd);
      if (due.length === 0) return null;
      const rate = (acc.productConfigId && configs.get(acc.productConfigId)) || settings.defaultSavingsFinePerHundred;
      const perRow = due.map((r) => ({ r, fine: termDepositLateFine({ amountDue: r.amountDue, amountPaid: r.amountPaid, lateFeePerHundred: rate }) }));
      const total = sum(perRow.map((x) => x.fine));
      if (!(await claimAssessment(tx, id, "TERM_DEPOSIT", year, month, "09", total))) return null;
      for (const { r, fine } of perRow) {
        await tx.termInstallmentSchedule.update({ where: { id: r.id }, data: { fineAssessed: toDbMoney(money(r.fineAssessed).plus(fine)), ...(r.status === "PENDING" ? { status: "OVERDUE" } : {}) } });
      }
      const missed = unpaidPastDue(acc.installmentSchedule, asOf);
      const unpaid = money(acc.unpaidLateFine).plus(total);
      await tx.termDepositAccount.update({ where: { id }, data: { unpaidLateFine: toDbMoney(unpaid), consecutiveMissedCount: missed } });
      if (total.gt(0)) {
        await postSubLedgerTx(tx, {
          voucherNo, transactionType: "SAVINGS_FINE_ASSESSED", memberId: acc.memberId, referenceAccountType: "TERM_DEPOSIT", referenceAccountId: id, referenceAccountNo: acc.accountNumber,
          rowCode: "09", debitAmount: total, balanceAfter: unpaid, collectedOrPreparedBy: actor.id, journalEntryId: null,
          remarks: `Late fine ${month}/${year} (${missed} missed)`,
        });
      }
      return total;
    }, txOpts);
    if (fine) { out.termDeposits++; out.termFines = out.termFines.plus(fine); }
  }

  // Code 05 — members admitted before this month whose posted share deposits between the 1st and
  // the grace day fall short of the mandatory monthly share amount.
  const mandatory = money(settings.mandatoryMonthlyShareAmt);
  const shareFine = money(settings.defaultShareFineAmt);
  if (mandatory.gt(0) && shareFine.gt(0)) {
    const accounts = await prisma.shareAccount.findMany({
      where: { status: { not: "CLOSED" }, member: { status: "ACTIVE", admissionDate: { lt: w.monthStart } } },
      select: { id: true },
    });
    const paid = await prisma.receiptLineItem.groupBy({
      by: ["targetSubAccountId"],
      where: { subTypeKey: "SHARE_DEPOSIT", targetSubAccountId: { in: accounts.map((a) => a.id) }, receipt: { status: "POSTED", receiptDate: { gte: w.monthStart, lte: w.graceEnd } } },
      _sum: { amount: true },
    });
    const paidBy = new Map(paid.map((p) => [p.targetSubAccountId, money(p._sum.amount ?? 0)]));
    for (const { id } of accounts.filter((a) => (paidBy.get(a.id) ?? ZERO).lt(mandatory))) {
      const fined = await prisma.$transaction(async (tx) => {
        await beginPosting(tx, asOf);
        await lockAccountForUpdate(tx, "ShareAccount", id);
        if (!(await claimAssessment(tx, id, "SHARE", year, month, "05", shareFine))) return false;
        const acc = await tx.shareAccount.findUniqueOrThrow({ where: { id } });
        const unpaid = money(acc.unpaidShareFine).plus(shareFine);
        await tx.shareAccount.update({ where: { id }, data: { unpaidShareFine: toDbMoney(unpaid) } });
        await postSubLedgerTx(tx, {
          voucherNo, transactionType: "SHARE_FINE_ASSESSED", memberId: acc.memberId, referenceAccountType: "SHARE", referenceAccountId: id, referenceAccountNo: acc.accountNumber,
          rowCode: "05", debitAmount: shareFine, balanceAfter: unpaid, collectedOrPreparedBy: actor.id, journalEntryId: null,
          remarks: `Missed mandatory share deposit ${month}/${year}`,
        });
        return true;
      }, txOpts);
      if (fined) { out.shares++; out.shareFines = out.shareFines.plus(shareFine); }
    }
  }
  return { ...out, loanFines: out.loanFines.toFixed(2), termFines: out.termFines.toFixed(2), shareFines: out.shareFines.toFixed(2) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Job 3 — Defaulter detection + bilingual SMS / email (member at ≥ threshold, guarantors at ≥ 4)
// ─────────────────────────────────────────────────────────────────────────────

/** True when this notice already went out this (Dhaka) month — keeps re-runs from re-sending. */
async function alreadyNotified(channel: "SMS" | "EMAIL", triggerReason: string, recipientAddress: string, accountNo: string, monthStart: Date) {
  const hit = await prisma.notificationLog.findFirst({
    where: { channel, triggerReason, recipientAddress, messageBody: { contains: accountNo }, sentAt: { gte: new Date(monthStart.getTime() - 6 * 3_600_000) } },
    select: { id: true },
  });
  return hit !== null;
}

export async function detectDefaulters(actor: JobActor, asOf: Date) {
  const w = await billingWindow(asOf);
  if (w.inGrace) return { skipped: "GRACE_PERIOD" as const, graceEnd: isoDate(w.graceEnd) };
  const threshold = w.settings.defaulterMonthsThreshold;
  const phone = w.settings.phone;
  const out = { newDefaulters: 0, loansInDefault: 0, termDepositsInDefault: 0, smsSent: 0, smsFailed: 0, emailsSent: 0, guarantorAlerts: 0, accounts: [] as string[] };
  const tally = (s: DeliveryStatus | "DISABLED", kind: "sms" | "email") => {
    if (s === "SENT" && kind === "sms") out.smsSent++;
    else if (s === "SENT") out.emailsSent++;
    else if (s === "FAILED" && kind === "sms") out.smsFailed++;
  };

  interface Notice { memberId: string; mobile: string; email: string | null; nameEn: string; nameBn: string; memberNo: string; accountNo: string; missed: number; totalDue: Decimal }
  const notifyMember = async (n: Notice) => {
    const msg = SmsTemplates.defaulterNotice({ nameBn: n.nameBn, nameEn: n.nameEn, memberNo: n.memberNo, accountNo: n.accountNo, missedMonths: n.missed, totalDueBdt: n.totalDue.toFixed(2), phone });
    if (!(await alreadyNotified("SMS", "DEFAULTER_3_MONTHS", n.mobile, n.accountNo, w.monthStart))) {
      tally(await dispatchMemberSms({ memberId: n.memberId, recipientPhone: n.mobile, messageBn: msg.bn, messageEn: msg.en, triggerReason: "DEFAULTER_3_MONTHS" }), "sms");
    }
    if (n.email && !(await alreadyNotified("EMAIL", "DEFAULTER_3_MONTHS", n.email, n.accountNo, w.monthStart))) {
      tally(await dispatchMemberEmail({ memberId: n.memberId, to: n.email, subject: `তাগিদ পত্র / Overdue Notice — ${n.accountNo}`, text: `${msg.bn}\n\n${msg.en}`, triggerReason: "DEFAULTER_3_MONTHS" }), "email");
    }
  };

  // Loans
  const loans = await prisma.loanAccount.findMany({
    where: { lifecycleStatus: { in: ["ACTIVE", "OVERDUE", "DEFAULTER"] }, consecutiveMissedCount: { gte: threshold } },
    include: {
      member: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true, mobileNumber: true, email: true } },
      guarantors: { where: { OR: [{ relationship: null }, { relationship: { not: "SELF" } }] }, select: { guarantorName: true, guarantorPhone: true, guarantorMemberId: true, guarantorMember: { select: { email: true } } } },
      repaymentSchedule: { where: { isPaid: false, status: { not: "WAIVED" }, dueDate: { lt: asOf } }, select: { totalDue: true, principalPaid: true, interestPaid: true } },
    },
  });
  for (const loan of loans) {
    if (loan.lifecycleStatus !== "DEFAULTER") {
      const changed = await prisma.$transaction(async (tx) => {
        await lockAccountForUpdate(tx, "LoanAccount", loan.id);
        const res = await tx.loanAccount.updateMany({
          where: { id: loan.id, lifecycleStatus: { in: ["ACTIVE", "OVERDUE"] }, consecutiveMissedCount: { gte: threshold } },
          data: { lifecycleStatus: "DEFAULTER", status: "DEFAULTER" },
        });
        if (res.count) await writeAudit(tx, { actor, action: "LOAN_DEFAULTER", entityType: "LoanAccount", entityId: loan.id, before: { lifecycleStatus: loan.lifecycleStatus }, after: { lifecycleStatus: "DEFAULTER", consecutiveMissedCount: loan.consecutiveMissedCount } });
        return res.count > 0;
      });
      if (!changed) continue;
      out.newDefaulters++;
    }
    out.loansInDefault++;
    out.accounts.push(loan.accountNumber);
    const totalDue = sum(loan.repaymentSchedule.map((r) => money(r.totalDue).minus(money(r.principalPaid)).minus(money(r.interestPaid)))).plus(money(loan.unpaidLoanFine));
    const m = loan.member;
    await notifyMember({ memberId: m.id, mobile: m.mobileNumber, email: m.email, nameEn: m.fullNameEn, nameBn: m.fullNameBn, memberNo: m.memberNumber, accountNo: loan.accountNumber, missed: loan.consecutiveMissedCount, totalDue });

    if (loan.consecutiveMissedCount >= GUARANTOR_ESCALATION_MONTHS) {
      for (const g of loan.guarantors) {
        const msg = SmsTemplates.guarantorNotice({ guarantorName: g.guarantorName, borrowerNameBn: m.fullNameBn, borrowerNameEn: m.fullNameEn, borrowerNo: m.memberNumber, accountNo: loan.accountNumber, missedMonths: loan.consecutiveMissedCount, totalDueBdt: totalDue.toFixed(2), phone });
        const logMember = g.guarantorMemberId ?? m.id;
        if (!(await alreadyNotified("SMS", "GUARANTOR_4_MONTHS", g.guarantorPhone, loan.accountNumber, w.monthStart))) {
          const s = await dispatchMemberSms({ memberId: logMember, recipientPhone: g.guarantorPhone, messageBn: msg.bn, messageEn: msg.en, triggerReason: "GUARANTOR_4_MONTHS" });
          tally(s, "sms");
          if (s === "SENT") out.guarantorAlerts++;
        }
        const email = g.guarantorMember?.email;
        if (email && !(await alreadyNotified("EMAIL", "GUARANTOR_4_MONTHS", email, loan.accountNumber, w.monthStart))) {
          tally(await dispatchMemberEmail({ memberId: logMember, to: email, subject: `জামিনদার সতর্কতা / Guarantor Alert — ${loan.accountNumber}`, text: `${msg.bn}\n\n${msg.en}`, triggerReason: "GUARANTOR_4_MONTHS" }), "email");
        }
      }
    }
  }

  // MSS / CESS term deposits
  const tds = await prisma.termDepositAccount.findMany({
    where: { status: { in: ["ACTIVE", "DEFAULTER"] }, consecutiveMissedCount: { gte: threshold } },
    include: {
      member: { select: { id: true, memberNumber: true, fullNameEn: true, fullNameBn: true, mobileNumber: true, email: true } },
      installmentSchedule: { where: { isPaid: false, status: { not: "WAIVED" }, dueDate: { lt: asOf } }, select: { amountDue: true, amountPaid: true } },
    },
  });
  for (const td of tds) {
    if (td.status !== "DEFAULTER") {
      const changed = await prisma.$transaction(async (tx) => {
        await lockAccountForUpdate(tx, "TermDepositAccount", td.id);
        const res = await tx.termDepositAccount.updateMany({ where: { id: td.id, status: "ACTIVE", consecutiveMissedCount: { gte: threshold } }, data: { status: "DEFAULTER" } });
        if (res.count) await writeAudit(tx, { actor, action: "TERM_DEPOSIT_DEFAULTER", entityType: "TermDepositAccount", entityId: td.id, before: { status: td.status }, after: { status: "DEFAULTER", consecutiveMissedCount: td.consecutiveMissedCount } });
        return res.count > 0;
      });
      if (!changed) continue;
      out.newDefaulters++;
    }
    out.termDepositsInDefault++;
    out.accounts.push(td.accountNumber);
    const totalDue = sum(td.installmentSchedule.map((r) => money(r.amountDue).minus(money(r.amountPaid)))).plus(money(td.unpaidLateFine));
    const m = td.member;
    await notifyMember({ memberId: m.id, mobile: m.mobileNumber, email: m.email, nameEn: m.fullNameEn, nameBn: m.fullNameBn, memberNo: m.memberNumber, accountNo: td.accountNumber, missed: td.consecutiveMissedCount, totalDue });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Job 4 — Bi-annual General Savings interest draft (manager posts it from /savings/biannual-interest)
// ─────────────────────────────────────────────────────────────────────────────

export async function draftBiannualInterest(asOf: Date) {
  const year = asOf.getUTCFullYear();
  const period: HalfYearPeriod = asOf.getUTCMonth() < 6 ? "JAN_JUN" : "JUL_DEC";
  const p = await previewBiannualInterest(year, period);
  return { year, period, postingDate: p.postingDate, accounts: p.rows.length, postable: p.postable, alreadyPosted: p.rows.filter((r) => r.alreadyPosted).length, totalInterest: p.totalInterest };
}

// ─────────────────────────────────────────────────────────────────────────────
// Runner
// ─────────────────────────────────────────────────────────────────────────────

export type JobTrigger = "SCHEDULED" | "MANUAL" | "STARTUP";
// ponytail: in-process overlap guard only; add a pg advisory lock if the app ever runs on more than one node.
const running = new Set<JobKey>();

/** Runs one job, timing it and writing a JOB_RUN audit row whether it succeeds or fails. */
export async function runJob(key: JobKey, opts: { actor?: JobActor; trigger: JobTrigger; asOf?: Date }) {
  if (!JOB_KEYS.includes(key)) throw new HttpError(404, "UNKNOWN_JOB", `No job named ${key}.`);
  if (running.has(key)) throw new HttpError(409, "JOB_RUNNING", `${key} is already running.`);
  running.add(key);
  const actor = opts.actor ?? (await getSystemActor());
  const asOf = opts.asOf ?? businessToday();
  const started = Date.now();
  try {
    const summary =
      key === "EOD_SAVINGS_SNAPSHOT" ? await snapshotSavingsBalances(asOf)
      : key === "LATE_FEE_ASSESSMENT" ? await assessLateFees(actor, asOf)
      : key === "DEFAULTER_DETECTION" ? await detectDefaulters(actor, asOf)
      : await draftBiannualInterest(asOf);
    const result = { ok: true as const, job: key, trigger: opts.trigger, asOf: isoDate(asOf), durationMs: Date.now() - started, summary };
    await writeAudit(prisma, { actor, action: "JOB_RUN", entityType: "ScheduledJob", entityId: key, after: result });
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const result = { ok: false as const, job: key, trigger: opts.trigger, asOf: isoDate(asOf), durationMs: Date.now() - started, error: message.slice(0, 1000) };
    await writeAudit(prisma, { actor, action: "JOB_RUN", entityType: "ScheduledJob", entityId: key, after: result }).catch(() => undefined);
    if (err instanceof HttpError) throw err;
    console.error(`[jobs] ${key} failed`, err);
    return result;
  } finally {
    running.delete(key);
  }
}

/** Latest JOB_RUN per job for the Settings screen. */
export async function lastJobRuns() {
  const rows = await Promise.all(
    JOB_KEYS.map((k) => prisma.auditLog.findFirst({ where: { action: "JOB_RUN", entityId: k }, orderBy: { createdAt: "desc" }, select: { entityId: true, createdAt: true, afterData: true, user: { select: { username: true } } } })),
  );
  return rows.filter((r): r is NonNullable<typeof r> => r !== null).map((r) => ({ job: r.entityId as JobKey, at: r.createdAt.toISOString(), by: r.user.username, result: r.afterData as Prisma.JsonObject }));
}
