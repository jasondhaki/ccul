/**
 * Opening MSS / CESS term deposits and FDRs (docs/domain_and_financial_rules.md §6.2–§6.4).
 * Opening creates the contract and its schedule only; money arrives through the receipt engine
 * (code 08 installments, code 11 FDR_DEPOSIT) so every taka still flows through one ledger path.
 */
import type { FdrPayoutMode, Prisma } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { normalizeBengaliDigits } from "@/lib/formatters";
import {
  addMonths,
  businessToday,
  FDR_TENURE_MONTHS,
  fdrInterest,
  generateTermInstallmentSchedule,
  isoDate,
  termMaturity,
  toDateOnly,
  validateCessChildAge,
} from "@/lib/interest-calculator";
import { money, toDbMoney } from "@/lib/money";
import { buildMemberScopeWhere, HttpError } from "@/lib/rbac";
import { deleteUploads, saveUpload } from "@/lib/storage";
import { bdDateSchema } from "@/lib/validations/kyc";
import type { SessionUser } from "@/types/auth";

export const SCHEME_WRITE_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT"] as const;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.invalidDate");

export const openTermSchema = z.object({
  memberId: z.string().min(1).max(64),
  productConfigId: z.string().min(1).max(64),
  startDate: isoDay,
  childFullName: z.string().trim().max(120).optional(),
  childDateOfBirth: bdDateSchema.optional(),
});
export type OpenTermInput = z.infer<typeof openTermSchema>;

export const openFdrSchema = z.object({
  memberId: z.string().min(1).max(64),
  principalAmount: z.preprocess((v) => (typeof v === "string" ? normalizeBengaliDigits(v).trim() : v), z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, "validation.invalidAmount")),
  tenureMonths: z.number().int().refine((n) => (FDR_TENURE_MONTHS as readonly number[]).includes(n), "validation.required"),
  interestRate: z.preprocess((v) => (typeof v === "string" ? normalizeBengaliDigits(v).trim() : v), z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, "validation.invalidPercent")),
  payoutMode: z.enum(["AT_MATURITY", "MONTHLY", "QUARTERLY", "YEARLY"]),
  startDate: isoDay,
  autoRenew: z.boolean().default(false),
});
export type OpenFdrInput = z.infer<typeof openFdrSchema>;

const unprocessable = (code: string, message: string) => new HttpError(422, code, message);
type Meta = { ipAddress?: string | null; userAgent?: string | null };

/** Serializes account numbering per member. */
async function lockMember(tx: Prisma.TransactionClient, user: SessionUser, memberId: string) {
  const member = await tx.member.findFirst({ where: { AND: [{ id: memberId }, buildMemberScopeWhere(user)] }, select: { id: true, memberNumber: true, status: true } });
  if (!member) throw new HttpError(404, "MEMBER_NOT_FOUND", "Member not found.");
  if (member.status !== "ACTIVE") throw unprocessable("MEMBER_NOT_ACTIVE", `Member ${member.memberNumber} is ${member.status.toLowerCase()}.`);
  await tx.$queryRawUnsafe(`SELECT id FROM "Member" WHERE id = $1 FOR UPDATE`, member.id);
  return member;
}

function checkStartDate(raw: string) {
  const start = toDateOnly(raw);
  const today = businessToday();
  if (start > today) throw unprocessable("FUTURE_DATE", "Start date cannot be in the future.");
  if (start < addMonths(today, -1)) throw unprocessable("START_TOO_OLD", "Start date can be at most one month in the past.");
  return start;
}

export async function openTermDeposit(user: SessionUser, input: OpenTermInput, document: File | null, meta: Meta = {}) {
  const start = checkStartDate(input.startDate);
  const product = await prisma.schemeProductConfig.findUnique({ where: { id: input.productConfigId } });
  if (!product || !product.isActive) throw unprocessable("PRODUCT_NOT_FOUND", "Choose an active scheme product.");
  const cess = product.schemeType === "CHILD_EDUCATION_SAVINGS";

  let child: { name: string; dob: Date; ageDays: number } | null = null;
  if (cess) {
    if (!input.childFullName || !input.childDateOfBirth) throw unprocessable("CHILD_REQUIRED", "Child's name and date of birth are required for CESS.");
    const dob = toDateOnly(input.childDateOfBirth);
    const age = validateCessChildAge(dob, start);
    if (!age.ok) throw unprocessable("CESS_CHILD_AGE", age.error.en);
    if (!document) throw unprocessable("CESS_DOCUMENT_REQUIRED", "Upload the Birth Registration Certificate or School Admission proof.");
    child = { name: input.childFullName, dob, ageDays: age.ageDays };
  }

  const maturity = termMaturity({
    calculationMode: product.calculationMode,
    monthlyInstallment: product.monthlyInstallment,
    totalInstallments: product.totalInstallments,
    annualRatePercent: product.annualInterestRate,
    maturityBonusAmount: product.maturityBonusAmount,
    guaranteedMaturityAmt: product.guaranteedMaturityAmt,
  });
  const schedule = generateTermInstallmentSchedule({ startDate: start, totalInstallments: product.totalInstallments, monthlyInstallment: product.monthlyInstallment });

  // Store the KYC document first; delete it again if the transaction fails.
  const docKey = cess && document ? await saveUpload("kyc", "document", document) : null;
  try {
    return await prisma.$transaction(async (tx) => {
      const member = await lockMember(tx, user, input.memberId);
      const prefix = cess ? "CESS" : "DPS";
      const existing = await tx.termDepositAccount.findMany({ where: { memberId: member.id }, select: { accountNumber: true } });
      const used = new Set(existing.map((e) => e.accountNumber.split("-").pop()));
      let n = existing.length;
      while (used.has(letters(n))) n++;
      const accountNumber = `${prefix}-${member.memberNumber}-${letters(n)}`;

      const acc = await tx.termDepositAccount.create({
        data: {
          memberId: member.id,
          accountNumber,
          productConfigId: product.id,
          schemeType: product.schemeType,
          tenureYears: product.tenureYears,
          monthlyInstallment: product.monthlyInstallment,
          totalInstallments: product.totalInstallments,
          expectedMaturityAmount: toDbMoney(maturity.maturityAmount),
          bonusAmount: product.maturityBonusAmount,
          childFullName: child?.name ?? null,
          childDateOfBirth: child?.dob ?? null,
          childAgeDaysAtEnroll: child?.ageDays ?? null,
          birthCertOrSchoolDocUrl: docKey,
          startDate: start,
          maturityDate: addMonths(start, product.totalInstallments),
          installmentSchedule: {
            create: schedule.map((r) => ({ installmentNo: r.installmentNo, billingYear: r.billingYear, billingMonth: r.billingMonth, dueDate: r.dueDate, amountDue: toDbMoney(r.amountDue) })),
          },
        },
      });
      await writeAudit(tx, {
        actor: user, action: "OPEN_TERM_DEPOSIT", entityType: "TermDepositAccount", entityId: acc.id,
        after: { accountNumber, product: product.productCode, start: isoDate(start), expectedMaturity: maturity.maturityAmount.toFixed(2), child: child ? { name: child.name, ageDays: child.ageDays } : null },
        ...meta,
      });
      return { id: acc.id, accountNumber, memberNumber: member.memberNumber, expectedMaturityAmount: maturity.maturityAmount.toFixed(2), maturityDate: isoDate(acc.maturityDate), installments: product.totalInstallments };
    });
  } catch (err) {
    await deleteUploads([docKey]);
    throw err;
  }
}

/** A, B, …, Z, AA, AB, … */
function letters(n: number): string {
  let s = "";
  for (let k = n; k >= 0; k = Math.floor(k / 26) - 1) s = String.fromCharCode(65 + (k % 26)) + s;
  return s;
}

export async function openFdr(user: SessionUser, input: OpenFdrInput, meta: Meta = {}) {
  const start = checkStartDate(input.startDate);
  const principal = money(input.principalAmount);
  if (principal.lt(1000)) throw unprocessable("FDR_MIN_PRINCIPAL", "FDR principal must be at least 1,000.00.");
  const rate = money(input.interestRate);
  if (rate.lte(0) || rate.gt(20)) throw unprocessable("INVALID_RATE", "Interest rate must be between 0.01% and 20%.");
  const quote = fdrInterest({ principal, annualRatePercent: rate, tenureMonths: input.tenureMonths, payoutMode: input.payoutMode as FdrPayoutMode });

  return prisma.$transaction(async (tx) => {
    const member = await lockMember(tx, user, input.memberId);
    const count = await tx.fdrAccount.count({ where: { memberId: member.id } });
    let seq = count + 1;
    while (await tx.fdrAccount.findUnique({ where: { accountNumber: `FDR-${member.memberNumber}-${String(seq).padStart(2, "0")}` }, select: { id: true } })) seq++;
    const accountNumber = `FDR-${member.memberNumber}-${String(seq).padStart(2, "0")}`;
    const fdr = await tx.fdrAccount.create({
      data: {
        memberId: member.id,
        accountNumber,
        principalAmount: toDbMoney(principal),
        tenureMonths: input.tenureMonths,
        interestRate: rate.toFixed(2),
        payoutMode: input.payoutMode,
        maturityAmount: toDbMoney(quote.maturityAmount),
        startDate: start,
        maturityDate: addMonths(start, input.tenureMonths),
        autoRenew: input.autoRenew,
      },
    });
    await writeAudit(tx, {
      actor: user, action: "OPEN_FDR", entityType: "FdrAccount", entityId: fdr.id,
      after: { accountNumber, principal: principal.toFixed(2), rate: rate.toFixed(2), tenureMonths: input.tenureMonths, payoutMode: input.payoutMode, maturityAmount: quote.maturityAmount.toFixed(2) },
      ...meta,
    });
    return { id: fdr.id, accountNumber, memberNumber: member.memberNumber, maturityAmount: quote.maturityAmount.toFixed(2), totalInterest: quote.totalInterest.toFixed(2), periodicPayout: quote.periodicPayout?.toFixed(2) ?? null, maturityDate: isoDate(fdr.maturityDate) };
  });
}

/** Data for the printable স্থায়ী আমানত সনদপত্র. */
export async function getFdrCertificate(user: SessionUser, id: string) {
  const fdr = await prisma.fdrAccount.findFirst({
    where: { id, member: buildMemberScopeWhere(user) },
    include: {
      member: {
        select: {
          memberNumber: true, fullNameEn: true, fullNameBn: true, fatherOrHusbandName: true, presentAddress: true, mobileNumber: true, photoUrl: true,
          nominees: { orderBy: { sharePercentage: "desc" }, select: { fullName: true, relationship: true, sharePercentage: true } },
        },
      },
    },
  });
  if (!fdr) throw new HttpError(404, "FDR_NOT_FOUND", "FDR not found.");
  const deposit = await prisma.subLedgerTransaction.findFirst({
    where: { referenceAccountId: fdr.id, transactionType: "FDR_OPEN_DEPOSIT" },
    orderBy: { createdAt: "desc" },
    select: { voucherNo: true, createdAt: true },
  });
  const reversals = await prisma.subLedgerTransaction.count({ where: { referenceAccountId: fdr.id, transactionType: "REVERSAL" } });
  const deposits = await prisma.subLedgerTransaction.count({ where: { referenceAccountId: fdr.id, transactionType: "FDR_OPEN_DEPOSIT" } });
  const q = fdrInterest({ principal: fdr.principalAmount, annualRatePercent: fdr.interestRate, tenureMonths: fdr.tenureMonths, payoutMode: fdr.payoutMode });
  return { fdr, funded: deposits - reversals > 0, depositReceiptNo: deposit?.voucherNo ?? null, totalInterest: q.totalInterest.toFixed(2), periodicPayout: q.periodicPayout?.toFixed(2) ?? null };
}
