/**
 * CMCCUL database seeder (docs/implementation_plan.md §1.5).
 *
 * 1. Reference data (idempotent upserts): SystemSetting, Chart of Accounts, MSS/CESS slabs,
 *    Holiday Calendar, Parish/Area zones, default staff.
 * 2. Sample portfolio (only when the Member table is empty): ~2 years of members, accounts,
 *    receipts, vouchers, schedules and interest postings, built through an in-memory
 *    double-entry book so every sub-ledger row, journal line and cached balance agrees.
 *
 * Re-seed from scratch with `npx prisma migrate reset` (ledger tables are append-only).
 */
import { PrismaClient, Prisma, type Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Decimal, money, round2, sum, ZERO } from "../src/lib/money";
import { CHART_OF_ACCOUNTS, getGlAccount, glBalanceDelta } from "../src/lib/chart-of-accounts";
import { resolveReceiptLine, paymentModeGl, type PaymentMode, type ReceiptCode } from "../src/lib/receipt-codes";
import { bangladeshHolidays } from "../src/lib/holiday-calendar";
import { amountInWords } from "../src/lib/number-to-words";
import { translate, type TranslationKey } from "../src/lib/i18n";
import {
  addDays,
  addMonths,
  daysInMonth,
  effectiveGraceEndDate,
  fdrInterest,
  generateLeaseSchedule,
  generateLoanSchedule,
  generateTermInstallmentSchedule,
  halfYearSavingsInterest,
  isoDate,
  loanLateFine,
  makeHolidayChecker,
  savingsMaxWithdrawable,
  shiftToWorkingDay,
  termDepositLateFine,
  termMaturity,
  toDateOnly,
  utcDate,
  type InterestMethod,
} from "../src/lib/interest-calculator";

const prisma = new PrismaClient();
const m2 = (d: Decimal) => round2(d).toFixed(2);

// ─── Clock ─────────────────────────────────────────────────────────────────────
const TODAY = toDateOnly(
  process.env.SEED_TODAY ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date()),
);
const HISTORY_START = utcDate(TODAY.getUTCFullYear() - 1, 1, 1);
const OPENING_DATE = addDays(HISTORY_START, -1);
const SEED_YEARS = [TODAY.getUTCFullYear() - 1, TODAY.getUTCFullYear(), TODAY.getUTCFullYear() + 1];

// ─── Deterministic PRNG (mulberry32) ──────────────────────────────────────────
let prngState = 164_2001;
function rnd(): number {
  prngState = (prngState + 0x6d2b79f5) | 0;
  let t = prngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randInt = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
const chance = (p: number) => rnd() < p;
const step = (min: number, max: number, unit: number) => money(randInt(min / unit, max / unit) * unit);
function pick<T>(items: readonly T[]): T {
  return items[Math.floor(rnd() * items.length)]!;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. REFERENCE DATA
// ═══════════════════════════════════════════════════════════════════════════

const AREAS = [
  { areaCode: "TEJGAON", nameEn: "Tejgaon Parish Zone", nameBn: "তেজগাঁও মণ্ডলী জোন", churchName: "Holy Rosary Church, Tejgaon", meetingDay: "SATURDAY" },
  { areaCode: "RAJABAZAR", nameEn: "West Rajabazar Zone", nameBn: "পশ্চিম রাজাবাজার জোন", churchName: "West Rajabazar Christian Fellowship", meetingDay: "SUNDAY" },
  { areaCode: "INDIRA-ROAD", nameEn: "Indira Road Zone", nameBn: "ইন্দিরা রোড জোন", churchName: "Indira Road Church Community", meetingDay: "MONDAY" },
] as const;

const STAFF: { username: string; role: Role; fullNameEn: string; fullNameBn: string; phone: string; area?: string }[] = [
  { username: "superadmin", role: "SUPER_ADMIN", fullNameEn: "Albert Rozario", fullNameBn: "আলবার্ট রোজারিও", phone: "01711000001" },
  { username: "manager", role: "MANAGER", fullNameEn: "Linda Gomes", fullNameBn: "লিন্ডা গোমেজ", phone: "01711000002" },
  { username: "accountant", role: "ACCOUNTANT", fullNameEn: "Sabina D'Costa", fullNameBn: "সাবিনা ডি'কস্তা", phone: "01711000003" },
  { username: "teller", role: "TELLER", fullNameEn: "Ronald Corraya", fullNameBn: "রোনাল্ড কোড়াইয়া", phone: "01711000004" },
  { username: "fo.tejgaon", role: "FIELD_OFFICER", fullNameEn: "Biplob Baroi", fullNameBn: "বিপ্লব বাড়ৈ", phone: "01711000005", area: "TEJGAON" },
  { username: "fo.rajabazar", role: "FIELD_OFFICER", fullNameEn: "Tapan Halder", fullNameBn: "তপন হালদার", phone: "01711000006", area: "RAJABAZAR" },
  { username: "auditor", role: "AUDITOR", fullNameEn: "Daniel Peris", fullNameBn: "ড্যানিয়েল পেরিস", phone: "01711000007" },
];

/** MSS 5/10Y & CESS 14/21Y slabs. Guaranteed amounts derive from the compound formula; replace with the printed bylaw chart if it differs. */
function schemeProducts() {
  const tiers = ["200", "500", "1000", "2000", "5000"];
  const plans = [
    { type: "MONTHLY_SAVINGS_SCHEME" as const, code: "MSS", years: 5, rate: "8.00", bonusInstallments: 0, en: "DPS (Monthly Savings Scheme)", bn: "ডিপিএস (মাসিক সঞ্চয় প্রকল্প)" },
    { type: "MONTHLY_SAVINGS_SCHEME" as const, code: "MSS", years: 10, rate: "9.00", bonusInstallments: 2, en: "DPS (Monthly Savings Scheme)", bn: "ডিপিএস (মাসিক সঞ্চয় প্রকল্প)" },
    { type: "CHILD_EDUCATION_SAVINGS" as const, code: "CESS", years: 14, rate: "9.50", bonusInstallments: 3, en: "Child Education Savings Scheme", bn: "শিশু শিক্ষা সঞ্চয়ী প্রকল্প" },
    { type: "CHILD_EDUCATION_SAVINGS" as const, code: "CESS", years: 21, rate: "10.00", bonusInstallments: 4, en: "Child Education Savings Scheme", bn: "শিশু শিক্ষা সঞ্চয়ী প্রকল্প" },
  ];
  return plans.flatMap((p) =>
    tiers.map((tier) => {
      const n = p.years * 12;
      const bonus = money(tier).mul(p.bonusInstallments);
      const { maturityAmount } = termMaturity({
        calculationMode: "EXACT_COMPOUND_FORMULA",
        monthlyInstallment: tier,
        totalInstallments: n,
        annualRatePercent: p.rate,
        maturityBonusAmount: bonus,
      });
      return {
        productCode: `${p.code}-${p.years}Y-${tier}`,
        nameEn: `${p.en} ${p.years} Years — BDT ${tier}/month`,
        nameBn: `${p.bn} ${p.years} বছর — মাসিক ${tier} টাকা`,
        schemeType: p.type,
        calculationMode: "BYLAW_SLAB_LOOKUP" as const,
        tenureYears: p.years,
        totalInstallments: n,
        monthlyInstallment: m2(money(tier)),
        annualInterestRate: p.rate,
        maturityBonusAmount: m2(bonus),
        guaranteedMaturityAmt: m2(maturityAmount),
      };
    }),
  );
}

async function seedReferenceData(staffPassword: string, staffPin: string) {
  await prisma.systemSetting.upsert({ where: { id: "default" }, update: {}, create: { id: "default", currentFiscalYear: TODAY.getUTCFullYear() } });

  for (const acc of CHART_OF_ACCOUNTS) {
    await prisma.glAccount.upsert({
      where: { code: acc.code },
      update: { nameEn: acc.nameEn, nameBn: acc.nameBn, category: acc.category },
      create: { ...acc, parentCode: `${acc.code[0]}000`, isSystemLocked: true },
    });
  }

  for (const p of schemeProducts()) {
    await prisma.schemeProductConfig.upsert({ where: { productCode: p.productCode }, update: {}, create: p });
  }

  // Gazetted holidays first, then every Friday (merging when a holiday lands on a Friday).
  const holidays = new Map<string, { holidayDate: Date; titleEn: string; titleBn: string; isFriday: boolean }>();
  for (const y of SEED_YEARS) {
    for (const h of bangladeshHolidays(y)) {
      holidays.set(isoDate(h.date), { holidayDate: h.date, titleEn: h.titleEn, titleBn: h.titleBn, isFriday: h.date.getUTCDay() === 5 });
    }
    for (let d = utcDate(y, 1, 1); d.getUTCFullYear() === y; d = addDays(d, 1)) {
      if (d.getUTCDay() === 5 && !holidays.has(isoDate(d))) {
        holidays.set(isoDate(d), { holidayDate: d, titleEn: "Weekly Holiday (Friday)", titleBn: "সাপ্তাহিক ছুটি (শুক্রবার)", isFriday: true });
      }
    }
  }
  await prisma.holidayCalendar.createMany({ data: [...holidays.values()], skipDuplicates: true });

  const areaIds = new Map<string, string>();
  for (const a of AREAS) {
    const row = await prisma.areaCenter.upsert({ where: { areaCode: a.areaCode }, update: {}, create: a });
    areaIds.set(a.areaCode, row.id);
  }

  const passwordHash = await bcrypt.hash(staffPassword, 12);
  const pinHash = await bcrypt.hash(staffPin, 12);
  const staffIds = new Map<string, string>();
  for (const s of STAFF) {
    const row = await prisma.user.upsert({
      where: { username: s.username },
      update: {},
      create: {
        username: s.username,
        email: `${s.username}@cmccul.local`,
        passwordHash,
        pinHash,
        fullNameEn: s.fullNameEn,
        fullNameBn: s.fullNameBn,
        phone: s.phone,
        role: s.role,
        assignedAreaId: s.area ? areaIds.get(s.area) : undefined,
      },
    });
    staffIds.set(s.username, row.id);
  }

  return { areaIds, staffIds, isHoliday: makeHolidayChecker([...holidays.values()].filter((h) => !h.isFriday).map((h) => h.holidayDate)) };
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. IN-MEMORY DOUBLE-ENTRY BOOK
// ═══════════════════════════════════════════════════════════════════════════

interface JLine { gl: string; debit?: Decimal; credit?: Decimal; memberId?: string; subAccountNo?: string; narration?: string }

class Book {
  journals: Prisma.JournalEntryCreateManyInput[] = [];
  journalLines: Prisma.JournalLineCreateManyInput[] = [];
  subLedger: Prisma.SubLedgerTransactionCreateManyInput[] = [];
  receipts: Prisma.CollectionReceiptCreateManyInput[] = [];
  receiptLines: Prisma.ReceiptLineItemCreateManyInput[] = [];
  vouchers: Prisma.PaymentVoucherCreateManyInput[] = [];
  glBalance = new Map<string, Decimal>(CHART_OF_ACCOUNTS.map((a) => [a.code, ZERO]));
  /** savingsAccountId → (YYYY-MM-DD → closing balance) */
  dailyBalances = new Map<string, Map<string, Decimal>>();
  nextReceiptNo = 20268;
  nextVoucherNo = 10001;
  private jvSeq = new Map<number, number>();
  private scrollSeq = new Map<string, number>();
  private clockSeq = new Map<string, number>();

  /** Business timestamps: from 10:00 Dhaka (04:00 UTC), two minutes apart within a day. */
  stamp(date: Date): Date {
    const key = isoDate(date);
    const n = (this.clockSeq.get(key) ?? 0) + 1;
    this.clockSeq.set(key, n);
    return new Date(date.getTime() + (4 * 60 + n * 2) * 60_000);
  }

  journal(date: Date, referenceType: string, referenceId: string | null, narration: string, lines: JLine[], createdById: string, fixedId?: string): string {
    const clean = lines.filter((l) => !(l.debit ?? ZERO).isZero() || !(l.credit ?? ZERO).isZero());
    const totalDebit = sum(clean.map((l) => l.debit ?? ZERO));
    const totalCredit = sum(clean.map((l) => l.credit ?? ZERO));
    if (!totalDebit.eq(totalCredit) || totalDebit.isZero()) {
      throw new Error(`UNBALANCED_SEED_JOURNAL (${narration}): Dr ${totalDebit} ≠ Cr ${totalCredit}`);
    }
    const id = fixedId ?? randomUUID();
    const year = date.getUTCFullYear();
    const seq = (this.jvSeq.get(year) ?? 0) + 1;
    this.jvSeq.set(year, seq);
    this.journals.push({
      id, entryNumber: `JV-${year}-${String(seq).padStart(5, "0")}`, entryDate: date, referenceType, referenceId,
      narration, totalDebit: m2(totalDebit), totalCredit: m2(totalCredit), createdById, createdAt: this.stamp(date),
    });
    for (const l of clean) {
      const debit = l.debit ?? ZERO;
      const credit = l.credit ?? ZERO;
      this.journalLines.push({
        id: randomUUID(), journalEntryId: id, glAccountCode: l.gl, debit: m2(debit), credit: m2(credit),
        memberId: l.memberId, subAccountNo: l.subAccountNo, lineNarration: l.narration,
      });
      const cat = getGlAccount(l.gl).category;
      this.glBalance.set(l.gl, this.glBalance.get(l.gl)!.plus(glBalanceDelta(cat, debit, credit)));
    }
    return id;
  }

  scroll(date: Date): number {
    const key = isoDate(date);
    const n = (this.scrollSeq.get(key) ?? 0) + 1;
    this.scrollSeq.set(key, n);
    return n;
  }

  snapshot(savingsId: string, date: Date, balance: Decimal) {
    if (!this.dailyBalances.has(savingsId)) this.dailyBalances.set(savingsId, new Map());
    this.dailyBalances.get(savingsId)!.set(isoDate(date), balance);
  }

  /** Closing balance on `date` (latest snapshot on or before it). */
  balanceOn(savingsId: string, date: Date): Decimal {
    const map = this.dailyBalances.get(savingsId);
    if (!map) return ZERO;
    const target = isoDate(date);
    let best: string | null = null;
    for (const k of map.keys()) if (k <= target && (best === null || k > best)) best = k;
    return best ? map.get(best)! : ZERO;
  }
}

// ─── Sub-account state ────────────────────────────────────────────────────────
interface MemberState { id: string; memberNumber: string; nameEn: string; nameBn: string; areaCode: string; admission: Date; legacy: boolean; shareMonthly: Decimal; payDay: number }
interface ShareState { id: string; memberId: string; accountNumber: string; balance: Decimal; lien: Decimal; lastDeposit: Date | null; opened: Date }
interface SavingsState { id: string; memberId: string; accountNumber: string; balance: Decimal; lien: Decimal; opened: Date }
interface TermRow { installmentNo: number; billingYear: number; billingMonth: number; dueDate: Date; amountDue: Decimal; amountPaid: Decimal; fineAssessed: Decimal; paidDate: Date | null }
interface TermState {
  id: string; memberId: string; accountNumber: string; productConfigId: string; schemeType: "MONTHLY_SAVINGS_SCHEME" | "CHILD_EDUCATION_SAVINGS";
  tenureYears: number; installment: Decimal; total: number; principal: Decimal; bonus: Decimal; expectedMaturity: Decimal; start: Date;
  rows: TermRow[]; stopFrom: Date | null; child?: { name: string; dob: Date; ageDays: number; docUrl: string };
  missed: number; unpaidFine: Decimal;
}
interface LoanRow { installmentNo: number; billingYear: number; billingMonth: number; dueDate: Date; principalDue: Decimal; interestDue: Decimal; totalDue: Decimal; principalPaid: Decimal; interestPaid: Decimal; fineAssessed: Decimal; paidDate: Date | null }
interface GuarantorPledge { memberId: string; name: string; phone: string; share: Decimal; savings: Decimal; relationship: string }
interface LoanState {
  id: string; memberId: string; accountNumber: string; loanType: "GENERAL_LOAN" | "FDR_BACKED_LOAN" | "EMERGENCY_LOAN";
  principal: Decimal; outstanding: Decimal; principalPaid: Decimal; interestPaid: Decimal; rate: string; method: InterestMethod;
  tenure: number; installment: Decimal; totalInterest: Decimal; lppf: Decimal; disbursed: Date; rows: LoanRow[];
  stopFrom: Date | null; ownPledgeShare: Decimal; ownPledgeSavings: Decimal; guarantors: GuarantorPledge[];
  backedByFdrId: string | null; settled: Date | null; missed: number; unpaidFine: Decimal; purpose: string;
}
interface FdrState { id: string; memberId: string; accountNumber: string; principal: Decimal; tenure: number; rate: string; maturity: Decimal; start: Date; lien: boolean }
interface LeaseState {
  id: string; memberId: string; leaseNumber: string; schedule: ReturnType<typeof generateLeaseSchedule>; disbursed: Date;
  paidCount: number; totalPaid: Decimal; principalRecovered: Decimal; profitEarned: Decimal; asset: { name: string; category: string; serial: string; reg: string; vendor: string; cost: Decimal; down: Decimal };
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. SAMPLE PORTFOLIO
// ═══════════════════════════════════════════════════════════════════════════

const MEMBERS: { en: string; bn: string; gender: "MALE" | "FEMALE"; area: string }[] = [
  { en: "Bernard Rozario", bn: "বার্নার্ড রোজারিও", gender: "MALE", area: "TEJGAON" },
  { en: "Mary D'Costa", bn: "মেরী ডি'কস্তা", gender: "FEMALE", area: "TEJGAON" },
  { en: "Anthony Corraya", bn: "এন্থনী কোড়াইয়া", gender: "MALE", area: "RAJABAZAR" },
  { en: "Shefali Gonsalves", bn: "শেফালী গনসালভেস", gender: "FEMALE", area: "INDIRA-ROAD" },
  { en: "Prodip Rodrigues", bn: "প্রদীপ রড্রিক্স", gender: "MALE", area: "TEJGAON" },
  { en: "Rita Baroi", bn: "রীতা বাড়ৈ", gender: "FEMALE", area: "RAJABAZAR" },
  { en: "Sujon Halder", bn: "সুজন হালদার", gender: "MALE", area: "INDIRA-ROAD" },
  { en: "Juliana Palma", bn: "জুলিয়ানা পালমা", gender: "FEMALE", area: "TEJGAON" },
  { en: "Robin Peris", bn: "রবিন পেরিস", gender: "MALE", area: "RAJABAZAR" },
  { en: "Agnes Costa", bn: "এগনেস কস্তা", gender: "FEMALE", area: "TEJGAON" },
  { en: "Michael Ribeiro", bn: "মাইকেল রিবেরু", gender: "MALE", area: "INDIRA-ROAD" },
  { en: "Rosaline Gomes", bn: "রোজালিন গোমেজ", gender: "FEMALE", area: "TEJGAON" },
  { en: "Teresa Cruze", bn: "তেরেজা ক্রুজ", gender: "FEMALE", area: "RAJABAZAR" },
  { en: "Stephen Tudu", bn: "স্টিফেন টুডু", gender: "MALE", area: "INDIRA-ROAD" },
  { en: "Monika Hasda", bn: "মনিকা হাসদা", gender: "FEMALE", area: "TEJGAON" },
  { en: "Paul Marandi", bn: "পল মারান্ডী", gender: "MALE", area: "RAJABAZAR" },
  { en: "Lucy Biswas", bn: "লুসি বিশ্বাস", gender: "FEMALE", area: "INDIRA-ROAD" },
  { en: "James Sarkar", bn: "জেমস সরকার", gender: "MALE", area: "TEJGAON" },
  { en: "Christina Mondal", bn: "খ্রীষ্টিনা মণ্ডল", gender: "FEMALE", area: "RAJABAZAR" },
  { en: "Francis Gomes", bn: "ফ্রান্সিস গোমেজ", gender: "MALE", area: "TEJGAON" },
  { en: "Elizabeth Rozario", bn: "এলিজাবেথ রোজারিও", gender: "FEMALE", area: "INDIRA-ROAD" },
  { en: "Patrick D'Silva", bn: "প্যাট্রিক ডি'সিলভা", gender: "MALE", area: "RAJABAZAR" },
  { en: "Shuvra Corraya", bn: "শুভ্রা কোড়াইয়া", gender: "FEMALE", area: "TEJGAON" },
  { en: "Nirmol Baroi", bn: "নির্মল বাড়ৈ", gender: "MALE", area: "INDIRA-ROAD" },
];
const MALE_FIRST = ["John", "Peter", "Joseph", "Thomas", "Simon", "Andrew", "Mark", "Lawrence"];
const FEMALE_FIRST = ["Margaret", "Anna", "Cecilia", "Martha", "Clara", "Rose", "Philomena", "Veronica"];
const RELATIONS = ["Spouse", "Son", "Daughter", "Brother", "Sister", "Mother", "Father"];
const NEW_ADMISSIONS = new Map<number, number>([[22, 3], [23, 9]]); // member index → admission month in current year

/** A tiny but valid PDF so CESS KYC links resolve to a real private file. */
function writeSampleKycPdf(relPath: string, title: string) {
  const root = process.env.LOCAL_UPLOAD_DIR ?? "./uploads";
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const text = `(${title.replace(/[()\\]/g, "")}) Tj`;
  const stream = `BT /F1 12 Tf 50 750 Td ${text} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  fs.writeFileSync(full, body);
}

async function seedSamplePortfolio(ctx: Awaited<ReturnType<typeof seedReferenceData>>) {
  const { areaIds, staffIds, isHoliday } = ctx;
  const S = (u: string) => staffIds.get(u)!;
  const teller = S("teller"), accountant = S("accountant"), manager = S("manager");
  const officerByArea: Record<string, string> = { TEJGAON: S("fo.tejgaon"), RAJABAZAR: S("fo.rajabazar"), "INDIRA-ROAD": S("fo.rajabazar") };
  const book = new Book();
  const products = await prisma.schemeProductConfig.findMany();
  const productByCode = new Map(products.map((p) => [p.productCode, p]));
  const workingDay = (d: Date) => shiftToWorkingDay(d, isHoliday);

  // ── Members, nominees, default Share & Savings accounts ─────────────────────
  const members: MemberState[] = [];
  const memberRows: Prisma.MemberCreateManyInput[] = [];
  const nomineeRows: Prisma.NomineeCreateManyInput[] = [];
  const shares = new Map<string, ShareState>();
  const savings = new Map<string, SavingsState>();
  const curYear = TODAY.getUTCFullYear();

  MEMBERS.forEach((p, i) => {
    const memberNumber = String(1031 + i);
    const admissionMonth = NEW_ADMISSIONS.get(i);
    const legacy = admissionMonth === undefined;
    const admission = legacy ? utcDate(randInt(1995, 2020), randInt(1, 12), randInt(1, 28)) : workingDay(utcDate(curYear, admissionMonth, randInt(2, 8)));
    const surname = p.en.split(" ").slice(1).join(" ");
    const id = randomUUID();
    const mobile = i === 11 ? "01711223344" : `01${pick(["3", "5", "6", "7", "8", "9"])}${String(randInt(10_000_000, 99_999_999))}`;
    members.push({ id, memberNumber, nameEn: p.en, nameBn: p.bn, areaCode: p.area, admission, legacy, shareMonthly: step(100, 500, 100), payDay: randInt(1, 10) });
    memberRows.push({
      id, memberNumber, passbookNumber: `PB-${memberNumber}`, fullNameEn: p.en, fullNameBn: p.bn,
      fatherOrHusbandName: `${pick(MALE_FIRST)} ${surname}`, motherName: `${pick(FEMALE_FIRST)} ${surname}`,
      dateOfBirth: utcDate(randInt(1958, 1998), randInt(1, 12), randInt(1, 28)), gender: p.gender,
      birthPlace: "Dhaka", churchName: AREAS.find((a) => a.areaCode === p.area)!.churchName, areaId: areaIds.get(p.area),
      assignedOfficerId: officerByArea[p.area], profession: pick(["Teacher", "Nurse", "Businessman", "Service Holder", "Driver", "Tailor", "Homemaker"]),
      presentAddress: `House ${randInt(1, 120)}, ${pick(["Tejgaon", "West Rajabazar", "Indira Road", "Farmgate", "Monipuripara"])}, Dhaka`,
      permanentAddress: `${pick(["Gazipur", "Barisal", "Gopalganj", "Dinajpur", "Mymensingh", "Khulna"])}`,
      mobileNumber: mobile, nidOrBirthCertNo: chance(0.5) ? String(randInt(1_000_000_000, 9_999_999_999)) : `19${randInt(70, 98)}${String(randInt(1e12, 9e12))}`,
      bloodGroup: pick(["A+", "B+", "O+", "AB+", "O-", "B-"]), admissionDate: admission, status: "ACTIVE",
    });
    const splits = pick([["100.00"], ["60.00", "40.00"], ["50.00", "25.00", "25.00"]]);
    splits.forEach((pct, k) => nomineeRows.push({
      memberId: id, fullName: `${pick(k % 2 ? FEMALE_FIRST : MALE_FIRST)} ${surname}`, relationship: RELATIONS[(i + k) % RELATIONS.length]!,
      address: "Same as member", phone: `017${String(randInt(10_000_000, 99_999_999))}`, sharePercentage: pct,
    }));
    shares.set(id, { id: randomUUID(), memberId: id, accountNumber: `SH-${memberNumber}`, balance: ZERO, lien: ZERO, lastDeposit: null, opened: admission });
    savings.set(id, { id: randomUUID(), memberId: id, accountNumber: `GS-${memberNumber}`, balance: ZERO, lien: ZERO, opened: admission });
  });
  for (const nm of new Set(nomineeRows.map((n) => n.memberId))) {
    const total = sum(nomineeRows.filter((n) => n.memberId === nm).map((n) => n.sharePercentage as string));
    if (!total.eq(100)) throw new Error("NOMINEE_SHARE_NOT_100");
  }
  const byIdx = (i: number) => members[i]!;

  // ── Posting helpers ─────────────────────────────────────────────────────────
  const subRow = (date: Date, voucherNo: string, type: Prisma.SubLedgerTransactionCreateManyInput["transactionType"], memberId: string,
    accType: string, accId: string, accNo: string, rowCode: string | null, debit: Decimal, credit: Decimal, balanceAfter: Decimal,
    actor: string, journalEntryId: string, mode: PaymentMode, remarks?: string) => {
    book.subLedger.push({
      id: randomUUID(), voucherNo, transactionType: type, memberId, referenceAccountType: accType, referenceAccountId: accId,
      referenceAccountNo: accNo, rowCode, debitAmount: m2(debit), creditAmount: m2(credit), balanceAfter: m2(balanceAfter),
      paymentMethod: mode, collectedOrPreparedBy: actor, journalEntryId, remarks, createdAt: book.stamp(date),
    });
  };

  interface RLine { code: ReceiptCode; subType: string; amount: Decimal; accountNo?: string; targetId?: string; post?: (ctx: { no: string; jv: string; date: Date; mode: PaymentMode; actor: string; memberId: string }) => void }

  function receipt(date: Date, member: MemberState, lines: RLine[], opts: { collector?: string; mode?: PaymentMode; remarks?: string } = {}) {
    const live = lines.filter((l) => l.amount.gt(0));
    if (!live.length) return;
    const mode: PaymentMode = opts.mode ?? (chance(0.8) ? "CASH" : pick(["BANK_TRANSFER", "MFS_BKASH", "MFS_NAGAD"] as const));
    const collector = opts.collector ?? (chance(0.75) ? teller : accountant);
    const no = String(book.nextReceiptNo++);
    const total = sum(live.map((l) => l.amount));
    const receiptId = randomUUID();
    const jv = book.journal(date, "COLLECTION_RECEIPT", receiptId, `Collection Receipt #${no} — ${member.nameEn} (${member.memberNumber})`, [
      { gl: paymentModeGl(mode), debit: total, memberId: member.id },
      ...live.map((l) => ({ gl: resolveReceiptLine(l.code, l.subType).glAccountCode, credit: l.amount, memberId: member.id, subAccountNo: l.accountNo, narration: `Code ${l.code} ${l.subType}` })),
    ], collector);
    const words = amountInWords(total);
    book.receipts.push({
      id: receiptId, idempotencyKey: randomUUID(), receiptNumber: no, scrollNumber: book.scroll(date), receiptDate: date, memberId: member.id,
      totalAmount: m2(total), amountInWordsEn: words.en, amountInWordsBn: words.bn, paymentMode: mode,
      bankOrMfsReference: mode === "CASH" ? null : `${mode === "BANK_TRANSFER" ? "BT" : "TRX"}${randInt(100000, 999999)}`,
      collectorId: collector, journalEntryId: jv, remarks: opts.remarks, createdAt: book.stamp(date),
    });
    for (const l of live) {
      const gl = resolveReceiptLine(l.code, l.subType).glAccountCode;
      book.receiptLines.push({
        receiptId, rowCode: l.code, subTypeKey: l.subType, accountNumber: l.accountNo, targetSubAccountId: l.targetId,
        descriptionEn: translate("en", `receipt.subTypes.${l.subType}` as TranslationKey),
        descriptionBn: translate("bn", `receipt.subTypes.${l.subType}` as TranslationKey),
        amount: m2(l.amount), glAccountCode: gl,
      });
      l.post?.({ no, jv, date, mode, actor: collector, memberId: member.id });
    }
  }

  function voucher(v: { date: Date; type: Prisma.PaymentVoucherCreateManyInput["voucherType"]; member?: MemberState; targetAccountId?: string; payee: string;
    amount: Decimal; debitGl: string; mode?: PaymentMode; creditGl?: string; narration: string; post?: (no: string, jv: string, actor: string) => void }) {
    const mode = v.mode ?? "CASH";
    const creditGl = v.creditGl ?? paymentModeGl(mode);
    const no = `PV-${book.nextVoucherNo++}`;
    const id = randomUUID();
    const jv = book.journal(v.date, "PAYMENT_VOUCHER", id, `${v.type} ${no} — ${v.narration}`, [
      { gl: v.debitGl, debit: v.amount, memberId: v.member?.id },
      { gl: creditGl, credit: v.amount, memberId: v.member?.id },
    ], accountant);
    const words = amountInWords(v.amount);
    book.vouchers.push({
      id, idempotencyKey: randomUUID(), voucherNumber: no, voucherDate: v.date, voucherType: v.type, memberId: v.member?.id,
      targetAccountId: v.targetAccountId, payeeName: v.payee, amount: m2(v.amount), amountInWordsEn: words.en, amountInWordsBn: words.bn,
      paymentMode: mode, chequeOrRefNo: mode === "CASH" ? null : `CHQ${randInt(100000, 999999)}`, narration: v.narration,
      debitGlCode: v.debitGl, creditGlCode: creditGl, preparedById: accountant, approvedById: manager, journalEntryId: jv, createdAt: book.stamp(v.date),
    });
    v.post?.(no, jv, accountant);
  }

  // Sub-account mutations (each appends its passbook row).
  const shareLine = (mem: MemberState, amount: Decimal, remarks?: string): RLine => {
    const acc = shares.get(mem.id)!;
    return { code: "01", subType: "SHARE_DEPOSIT", amount, accountNo: acc.accountNumber, targetId: acc.id, post: (c) => {
      acc.balance = acc.balance.plus(amount); acc.lastDeposit = c.date;
      subRow(c.date, c.no, "SHARE_DEPOSIT", c.memberId, "SHARE", acc.id, acc.accountNumber, "01", ZERO, amount, acc.balance, c.actor, c.jv, c.mode, remarks);
    } };
  };
  const savingsLine = (mem: MemberState, amount: Decimal): RLine => {
    const acc = savings.get(mem.id)!;
    return { code: "07", subType: "GENERAL_SAVINGS_DEPOSIT", amount, accountNo: acc.accountNumber, targetId: acc.id, post: (c) => {
      acc.balance = acc.balance.plus(amount); book.snapshot(acc.id, c.date, acc.balance);
      subRow(c.date, c.no, "SAVINGS_DEPOSIT", c.memberId, "SAVINGS", acc.id, acc.accountNumber, "07", ZERO, amount, acc.balance, c.actor, c.jv, c.mode);
    } };
  };

  // ── Opening balances b/f from the paper ledger ──────────────────────────────
  const openingLines: JLine[] = [];
  const openingJvId = randomUUID();
  const openingSub: (() => void)[] = [];
  let openingCredits = ZERO;
  for (const mem of members.filter((x) => x.legacy)) {
    const sh = shares.get(mem.id)!, sv = savings.get(mem.id)!;
    const shAmt = step(2000, 20000, 100), svAmt = step(1000, 45000, 50);
    sh.balance = shAmt; sv.balance = svAmt; sh.lastDeposit = OPENING_DATE;
    book.snapshot(sv.id, OPENING_DATE, svAmt);
    openingLines.push({ gl: "2010", credit: shAmt, memberId: mem.id, subAccountNo: sh.accountNumber }, { gl: "2020", credit: svAmt, memberId: mem.id, subAccountNo: sv.accountNumber });
    openingCredits = openingCredits.plus(shAmt).plus(svAmt);
    openingSub.push(() => {
      subRow(OPENING_DATE, "OPENING-BF", "SHARE_DEPOSIT", mem.id, "SHARE", sh.id, sh.accountNumber, null, ZERO, shAmt, shAmt, manager, openingJvId, "CASH", "Opening balance b/f from paper ledger");
      subRow(OPENING_DATE, "OPENING-BF", "SAVINGS_DEPOSIT", mem.id, "SAVINGS", sv.id, sv.accountNumber, null, ZERO, svAmt, svAmt, manager, openingJvId, "CASH", "Opening balance b/f from paper ledger");
    });
  }
  const reserve = money("1800000"), furniture = money("250000"), bankOpening = money("1500000");
  book.journal(OPENING_DATE, "MANUAL_JV", null, "Opening balances brought forward from the manual ledger", [
    { gl: "1010", debit: openingCredits.plus(reserve).minus(furniture).minus(bankOpening) },
    { gl: "1020", debit: bankOpening },
    { gl: "1080", debit: furniture },
    { gl: "3020", credit: reserve },
    ...openingLines,
  ], manager, openingJvId);
  openingSub.forEach((f) => f());

  // ── Term deposits (MSS / CESS) ──────────────────────────────────────────────
  const terms: TermState[] = [];
  const openTerm = (idx: number, type: TermState["schemeType"], years: number, tier: string, start: Date, suffix: string, stopFrom: Date | null) => {
    const mem = byIdx(idx);
    const product = productByCode.get(`${type === "MONTHLY_SAVINGS_SCHEME" ? "MSS" : "CESS"}-${years}Y-${tier}`)!;
    const startDay = workingDay(start);
    const t: TermState = {
      id: randomUUID(), memberId: mem.id, accountNumber: `${type === "MONTHLY_SAVINGS_SCHEME" ? "MSS" : "CESS"}-${mem.memberNumber}-${suffix}`,
      productConfigId: product.id, schemeType: type, tenureYears: years, installment: money(tier), total: years * 12, principal: ZERO,
      bonus: money(product.maturityBonusAmount.toString()), expectedMaturity: money(product.guaranteedMaturityAmt.toString()), start: startDay,
      rows: generateTermInstallmentSchedule({ startDate: startDay, totalInstallments: years * 12, monthlyInstallment: tier })
        .map((r) => ({ ...r, amountPaid: ZERO, fineAssessed: ZERO, paidDate: null })),
      stopFrom, missed: 0, unpaidFine: ZERO,
    };
    if (type === "CHILD_EDUCATION_SAVINGS") {
      const dob = utcDate(startDay.getUTCFullYear() - randInt(2, 10), randInt(1, 12), randInt(1, 28));
      const rel = `kyc/${startDay.getUTCFullYear()}/${randomUUID()}.pdf`;
      writeSampleKycPdf(rel, `Sample Birth Registration Certificate - ${mem.nameEn.split(" ")[1]} child (seed data)`);
      t.child = { name: `${pick(chance(0.5) ? MALE_FIRST : FEMALE_FIRST)} ${mem.nameEn.split(" ").slice(1).join(" ")}`, dob, ageDays: Math.round((startDay.getTime() - dob.getTime()) / 86_400_000), docUrl: rel };
    }
    terms.push(t);
  };
  const mStart = (offsetMonths: number) => addMonths(HISTORY_START, offsetMonths);
  const stopMonths = (n: number) => utcDate(TODAY.getUTCFullYear(), TODAY.getUTCMonth() + 1 - (n - 1), 1);
  ([[0, 5, "500", 0], [2, 10, "1000", 1], [4, 5, "200", 2], [7, 5, "2000", 3], [9, 10, "500", 4], [11, 5, "500", 5],
    [13, 10, "1000", 6], [16, 5, "5000", 8], [18, 10, "200", 10], [20, 5, "1000", 14]] as const)
    .forEach(([idx, yrs, tier, off]) => openTerm(idx, "MONTHLY_SAVINGS_SCHEME", yrs, tier, utcDate(mStart(off).getUTCFullYear(), mStart(off).getUTCMonth() + 1, 1), "A", idx === 7 ? stopMonths(4) : null));
  ([[3, 14, "500", 2], [11, 21, "500", 7], [14, 14, "1000", 5], [19, 21, "200", 12]] as const)
    .forEach(([idx, yrs, tier, off]) => openTerm(idx, "CHILD_EDUCATION_SAVINGS", yrs, tier, utcDate(mStart(off).getUTCFullYear(), mStart(off).getUTCMonth() + 1, 1), idx === 11 ? "B" : "A", null));

  const termLine = (t: TermState, row: TermRow): RLine => ({
    code: "08", subType: t.schemeType === "MONTHLY_SAVINGS_SCHEME" ? "MSS_DEPOSIT" : "CESS_DEPOSIT", amount: row.amountDue, accountNo: t.accountNumber, targetId: t.id,
    post: (c) => {
      row.amountPaid = row.amountDue; row.paidDate = c.date; t.principal = t.principal.plus(row.amountDue);
      subRow(c.date, c.no, "TERM_INSTALLMENT_DEPOSIT", c.memberId, "TERM_DEPOSIT", t.id, t.accountNumber, "08", ZERO, row.amountDue, t.principal, c.actor, c.jv, c.mode, `Installment ${row.installmentNo}/${t.total}`);
    },
  });

  // ── FDRs ────────────────────────────────────────────────────────────────────
  const fdrs: FdrState[] = [];
  const openFdr = (idx: number, principal: string, tenure: number, rate: string, start: Date) => {
    const mem = byIdx(idx);
    const r = fdrInterest({ principal, annualRatePercent: rate, tenureMonths: tenure, payoutMode: "AT_MATURITY" });
    const f: FdrState = { id: randomUUID(), memberId: mem.id, accountNumber: `FDR-${mem.memberNumber}-01`, principal: money(principal), tenure, rate, maturity: r.maturityAmount, start: workingDay(start), lien: false };
    fdrs.push(f);
    return f;
  };

  // ── Loans ───────────────────────────────────────────────────────────────────
  const loans: LoanState[] = [];
  const disburseLoan = (idx: number, type: LoanState["loanType"], principalReq: string, rate: string, method: InterestMethod, tenure: number,
    date: Date, opts: { stopFrom?: Date | null; fdr?: FdrState; guarantorIdx?: number[]; purpose: string }) => {
    const mem = byIdx(idx);
    const day = workingDay(date);
    let principal = money(principalReq);
    let ownShare = ZERO, ownSavings = ZERO;
    const pledges: GuarantorPledge[] = [];

    if (type === "GENERAL_LOAN") {
      // 100% coverage: borrower's unencumbered share+savings first, guarantors cover the rest.
      const sh = shares.get(mem.id)!, sv = savings.get(mem.id)!;
      ownShare = sh.balance.minus(sh.lien);
      ownSavings = Decimal.max(ZERO, savingsMaxWithdrawable({ currentBalance: sv.balance, lienLockedAmount: sv.lien, unpaidDepositFine: 0 }));
      let gap = principal.minus(ownShare).minus(ownSavings);
      if (gap.lte(0)) { ownSavings = Decimal.max(ZERO, principal.minus(ownShare)); ownShare = Decimal.min(ownShare, principal); gap = ZERO; }
      for (const gi of opts.guarantorIdx ?? []) {
        if (gap.lte(0)) break;
        const g = byIdx(gi), gsh = shares.get(g.id)!, gsv = savings.get(g.id)!;
        const pShare = Decimal.min(gap, gsh.balance.minus(gsh.lien));
        const pSav = Decimal.min(gap.minus(pShare), savingsMaxWithdrawable({ currentBalance: gsv.balance, lienLockedAmount: gsv.lien, unpaidDepositFine: 0 }));
        if (pShare.plus(pSav).lte(0)) continue;
        pledges.push({ memberId: g.id, name: g.nameEn, phone: memberRows.find((r) => r.id === g.id)!.mobileNumber, share: pShare, savings: pSav, relationship: "Fellow Member" });
        gap = gap.minus(pShare).minus(pSav);
      }
      if (gap.gt(0)) principal = principal.minus(gap).div(1000).floor().mul(1000); // shrink to available coverage
      if (principal.lte(0)) return;
      const covered = ownShare.plus(ownSavings).plus(sum(pledges.flatMap((p) => [p.share, p.savings])));
      if (covered.lt(principal)) throw new Error("GUARANTOR_COVERAGE_BELOW_PRINCIPAL");
      sh.lien = sh.lien.plus(ownShare); sv.lien = sv.lien.plus(ownSavings);
      for (const p of pledges) { shares.get(p.memberId)!.lien = shares.get(p.memberId)!.lien.plus(p.share); savings.get(p.memberId)!.lien = savings.get(p.memberId)!.lien.plus(p.savings); }
    }

    const sched = generateLoanSchedule({ principal, annualRatePercent: rate, installments: tenure, method, disbursementDate: day, isHoliday });
    const prefix = type === "FDR_BACKED_LOAN" ? "FDRLN" : "LN";
    const loan: LoanState = {
      id: randomUUID(), memberId: mem.id, accountNumber: `${prefix}-${mem.memberNumber}-0${loans.filter((l) => l.memberId === mem.id).length + 1}`,
      loanType: type, principal, outstanding: principal, principalPaid: ZERO, interestPaid: ZERO, rate, method, tenure,
      installment: sched.installmentAmount, totalInterest: sched.totalInterest, lppf: ZERO, disbursed: day,
      rows: sched.rows.map((r) => ({ installmentNo: r.installmentNo, billingYear: r.billingYear, billingMonth: r.billingMonth, dueDate: r.dueDate,
        principalDue: r.principalDue, interestDue: r.interestDue, totalDue: r.totalDue, principalPaid: ZERO, interestPaid: ZERO, fineAssessed: ZERO, paidDate: null })),
      stopFrom: opts.stopFrom ?? null, ownPledgeShare: ownShare, ownPledgeSavings: ownSavings, guarantors: pledges,
      backedByFdrId: opts.fdr?.id ?? null, settled: null, missed: 0, unpaidFine: ZERO, purpose: opts.purpose,
    };
    if (opts.fdr) opts.fdr.lien = true;
    loans.push(loan);

    voucher({ date: day, type: "LOAN_DISBURSEMENT", member: mem, targetAccountId: loan.id, payee: mem.nameEn, amount: principal,
      debitGl: type === "FDR_BACKED_LOAN" ? "1045" : "1040", mode: principal.gt(100000) ? "BANK_TRANSFER" : "CASH",
      narration: `${type.replace(/_/g, " ")} ${loan.accountNumber} disbursed (${opts.purpose})`,
      post: (no, jv, actor) => subRow(day, no, "LOAN_DISBURSEMENT", mem.id, "LOAN", loan.id, loan.accountNumber, null, principal, ZERO, principal, actor, jv, "CASH") });

    if (type !== "FDR_BACKED_LOAN") {
      const lppf = round2(principal.mul("0.01"));
      receipt(day, mem, [{ code: "04", subType: "LPPF_CONTRIBUTION", amount: lppf, accountNo: loan.accountNumber, targetId: loan.id, post: (c) => {
        loan.lppf = loan.lppf.plus(lppf);
        subRow(c.date, c.no, "LPPF_CONTRIBUTION", c.memberId, "LOAN", loan.id, loan.accountNumber, "04", ZERO, lppf, loan.outstanding, c.actor, c.jv, c.mode);
      } }], { mode: "CASH" });
    }
  };

  const loanLines = (loan: LoanState, row: LoanRow): RLine[] => {
    const fdr = loan.loanType === "FDR_BACKED_LOAN";
    return [
      { code: fdr ? "13" : "02", subType: fdr ? "FDR_LOAN_PRINCIPAL" : "LOAN_PRINCIPAL", amount: row.principalDue, accountNo: loan.accountNumber, targetId: loan.id, post: (c) => {
        row.principalPaid = row.principalDue; row.paidDate = c.date;
        loan.outstanding = loan.outstanding.minus(row.principalDue); loan.principalPaid = loan.principalPaid.plus(row.principalDue);
        subRow(c.date, c.no, "LOAN_PRINCIPAL_REPAYMENT", c.memberId, "LOAN", loan.id, loan.accountNumber, fdr ? "13" : "02", ZERO, row.principalDue, loan.outstanding, c.actor, c.jv, c.mode, `Kisti ${row.installmentNo}/${loan.tenure}`);
        if (loan.outstanding.isZero()) loan.settled = c.date;
      } },
      { code: fdr ? "14" : "03", subType: fdr ? "FDR_LOAN_INTEREST" : "LOAN_INTEREST", amount: row.interestDue, accountNo: loan.accountNumber, targetId: loan.id, post: (c) => {
        row.interestPaid = row.interestDue; loan.interestPaid = loan.interestPaid.plus(row.interestDue);
        subRow(c.date, c.no, "LOAN_INTEREST_PAYMENT", c.memberId, "LOAN", loan.id, loan.accountNumber, fdr ? "14" : "03", ZERO, row.interestDue, loan.outstanding, c.actor, c.jv, c.mode);
      } },
    ];
  };

  // ── Lease (Ijara) ───────────────────────────────────────────────────────────
  let lease: LeaseState | null = null;
  const openLease = (idx: number, date: Date) => {
    const mem = byIdx(idx);
    const day = workingDay(date);
    const asset = { name: "Bajaj RE 4-Stroke CNG Auto-Rickshaw", category: "VEHICLE", serial: `MD2A${randInt(100000, 999999)}`, reg: `DHAKA-METRO-THA-${randInt(11, 99)}-${randInt(1000, 9999)}`, vendor: "Uttara Motors Ltd.", cost: money("380000"), down: money("80000") };
    const schedule = generateLeaseSchedule({ assetCost: asset.cost, downPayment: asset.down, totalMarkupProfit: "54000", totalRentals: 24, buyoutResidualAmount: "1000", disbursementDate: day, isHoliday });
    const l: LeaseState = { id: randomUUID(), memberId: mem.id, leaseNumber: `LS-${mem.memberNumber}-01`, schedule, disbursed: day, paidCount: 0, totalPaid: ZERO, principalRecovered: ZERO, profitEarned: ZERO, asset };
    lease = l;
    receipt(day, mem, [{ code: "15", subType: "LEASE_DOWN_PAYMENT", amount: asset.down, accountNo: l.leaseNumber, targetId: l.id, post: (c) =>
      subRow(c.date, c.no, "LEASE_DOWN_PAYMENT", c.memberId, "LEASE", l.id, l.leaseNumber, "15", ZERO, asset.down, schedule.totalLeaseValue, c.actor, c.jv, c.mode, "Bayna / security deposit") }], { mode: "CASH" });
    voucher({ date: day, type: "LEASE_ASSET_PURCHASE", member: mem, targetAccountId: l.id, payee: asset.vendor, amount: asset.cost, debitGl: "1050", mode: "BANK_TRANSFER",
      narration: `Purchase of ${asset.name} (${asset.serial}) for lease ${l.leaseNumber}` });
  };
  const leaseLines = (l: LeaseState, rowIdx: number): RLine[] => {
    const row = l.schedule.rows[rowIdx]!;
    const outstandingAfter = () => l.schedule.totalLeaseValue.minus(l.totalPaid);
    return [
      { code: "15", subType: "LEASE_RENTAL", amount: row.expectedPrincipal, accountNo: l.leaseNumber, targetId: l.id, post: (c) => {
        l.totalPaid = l.totalPaid.plus(row.expectedPrincipal); l.principalRecovered = l.principalRecovered.plus(row.expectedPrincipal);
        subRow(c.date, c.no, "LEASE_RENTAL_PAYMENT", c.memberId, "LEASE", l.id, l.leaseNumber, "15", ZERO, row.expectedPrincipal, outstandingAfter(), c.actor, c.jv, c.mode, `Rental ${row.installmentNo} principal`);
      } },
      { code: "15", subType: "LEASE_PROFIT", amount: row.expectedProfit, accountNo: l.leaseNumber, targetId: l.id, post: (c) => {
        l.totalPaid = l.totalPaid.plus(row.expectedProfit); l.profitEarned = l.profitEarned.plus(row.expectedProfit); l.paidCount += 1;
        subRow(c.date, c.no, "LEASE_RENTAL_PAYMENT", c.memberId, "LEASE", l.id, l.leaseNumber, "15", ZERO, row.expectedProfit, outstandingAfter(), c.actor, c.jv, c.mode, `Rental ${row.installmentNo} profit`);
      } },
    ];
  };

  // ── Month-by-month history ──────────────────────────────────────────────────
  const savingsInterestRows: Prisma.SavingsInterestPostingCreateManyInput[] = [];
  const isActive = (mem: MemberState, d: Date) => mem.admission.getTime() <= d.getTime();
  const sameMonth = (y: number, mo: number, r: { billingYear: number; billingMonth: number }) => r.billingYear === y && r.billingMonth === mo;
  const stopped = (stopFrom: Date | null, y: number, mo: number) => stopFrom !== null && utcDate(y, mo, 1).getTime() >= stopFrom.getTime();

  for (let cursor = HISTORY_START; cursor.getTime() <= TODAY.getTime(); cursor = addMonths(cursor, 1)) {
    const y = cursor.getUTCFullYear(), mo = cursor.getUTCMonth() + 1;
    const offset = (y - HISTORY_START.getUTCFullYear()) * 12 + (mo - 1);
    const lastDay = utcDate(y, mo, daysInMonth(y, mo));

    // Contract events scheduled for this month.
    if (offset === 0) disburseLoan(0, "GENERAL_LOAN", "60000", "12.00", "REDUCING_BALANCE", 12, utcDate(y, mo, 15), { guarantorIdx: [2, 9], purpose: "Small business stock" });
    if (offset === 3) disburseLoan(5, "GENERAL_LOAN", "150000", "12.00", "REDUCING_BALANCE", 24, utcDate(y, mo, 20), { guarantorIdx: [7, 12, 16], purpose: "House repair" });
    if (offset === 5) openLease(4, utcDate(y, mo, 9));
    if (offset === 6) disburseLoan(15, "GENERAL_LOAN", "80000", "12.00", "REDUCING_BALANCE", 18, utcDate(y, mo, 14), { guarantorIdx: [13, 19], stopFrom: stopMonths(3), purpose: "Agricultural inputs" });
    if (offset === 8) disburseLoan(11, "GENERAL_LOAN", "100000", "13.00", "FLAT_RATE", 24, utcDate(y, mo, 8), { guarantorIdx: [0, 14], purpose: "Children's education" });
    if (offset === 13) disburseLoan(17, "GENERAL_LOAN", "120000", "12.00", "REDUCING_BALANCE", 24, utcDate(y, mo, 16), { guarantorIdx: [3, 10], purpose: "Shop expansion" });
    if (offset === 16) disburseLoan(21, "GENERAL_LOAN", "50000", "13.00", "FLAT_RATE", 12, utcDate(y, mo, 11), { guarantorIdx: [8], purpose: "Medical treatment" });
    if (offset === 17) disburseLoan(6, "EMERGENCY_LOAN", "20000", "12.00", "FLAT_RATE", 6, utcDate(y, mo, 8), { purpose: "Emergency family need" });

    // Monthly counter receipts per member.
    members.forEach((mem, i) => {
      const admittedThisMonth = !mem.legacy && mem.admission.getUTCFullYear() === y && mem.admission.getUTCMonth() + 1 === mo;
      const date = admittedThisMonth ? mem.admission : workingDay(utcDate(y, mo, mem.payDay));
      if (date.getTime() > TODAY.getTime() || !isActive(mem, date) || date.getUTCMonth() + 1 !== mo) return;

      const lines: RLine[] = [];
      if (admittedThisMonth) {
        lines.push({ code: "10", subType: "ADMISSION_FEE", amount: money("200") }, { code: "10", subType: "ADMISSION_FORM", amount: money("50") }, { code: "11", subType: "PASSBOOK_FEE", amount: money("100") });
      }
      lines.push(shareLine(mem, mem.shareMonthly), savingsLine(mem, admittedThisMonth ? money("500") : step(200, 3000, 50)));
      for (const t of terms.filter((x) => x.memberId === mem.id && !stopped(x.stopFrom, y, mo))) {
        const row = t.rows.find((r) => sameMonth(y, mo, r) && r.amountPaid.isZero());
        if (row && t.start.getTime() <= date.getTime()) lines.push(termLine(t, row));
      }
      for (const loan of loans.filter((l) => l.memberId === mem.id && !stopped(l.stopFrom, y, mo))) {
        const row = loan.rows.find((r) => sameMonth(y, mo, r) && r.paidDate === null);
        if (row) lines.push(...loanLines(loan, row));
      }
      const ls = lease as LeaseState | null;
      if (ls && ls.memberId === mem.id) {
        const idx = ls.schedule.rows.findIndex((r) => r.dueDate.getUTCFullYear() === y && r.dueDate.getUTCMonth() + 1 === mo);
        if (idx >= 0 && idx === ls.paidCount) lines.push(...leaseLines(ls, idx));
      }
      if (mo === 12) lines.push({ code: "13", subType: "DEV_FUND", amount: money("100") }, { code: "14", subType: "EDU_FUND", amount: money("100") });
      if (i === 10 && offset === 13) lines.push({ code: "12", subType: "DUPLICATE_PASSBOOK", amount: money("150") });
      if (i === 8 && offset === 15) lines.push({ code: "15", subType: "MISC_INCOME", amount: money("300") });
      receipt(date, mem, lines);
    });

    // FDRs opened via Code 11.
    const fdrOpen = (idx: number, principal: string, tenure: number, rate: string, day: number) => {
      const mem = byIdx(idx);
      const f = openFdr(idx, principal, tenure, rate, utcDate(y, mo, day));
      if (f.start.getTime() > TODAY.getTime()) return null;
      receipt(f.start, mem, [{ code: "11", subType: "FDR_DEPOSIT", amount: f.principal, accountNo: f.accountNumber, targetId: f.id, post: (c) =>
        subRow(c.date, c.no, "FDR_OPEN_DEPOSIT", c.memberId, "FDR", f.id, f.accountNumber, "11", ZERO, f.principal, f.principal, c.actor, c.jv, c.mode) }], { mode: "BANK_TRANSFER" });
      return f;
    };
    if (offset === 2) fdrOpen(9, "100000", 12, "9.00", 12);
    if (offset === 4) fdrOpen(12, "200000", 36, "9.50", 18);
    if (offset === 7) {
      const f = fdrOpen(18, "500000", 60, "10.00", 6);
      if (f) disburseLoan(18, "FDR_BACKED_LOAN", "300000", "11.00", "REDUCING_BALANCE", 24, utcDate(y, mo, 21), { fdr: f, purpose: "Against FDR (60% of principal)" });
    }

    // Mid-month walk-in deposits and withdrawals are queued, then posted in date order: posting them
    // loop-by-loop put a withdrawal dated the 21st after a deposit dated the 26th, which broke the
    // passbook's running balance and the daily snapshots the bi-annual interest is computed from.
    const midMonth: { d: Date; run: () => void }[] = [];
    // Walk-in savings deposits through the month (and a few today).
    for (const mem of members) {
      if (!chance(0.25)) continue;
      const d = workingDay(utcDate(y, mo, randInt(11, daysInMonth(y, mo) - 2)));
      const amount = step(500, 10000, 100);
      if (d.getTime() <= TODAY.getTime() && isActive(mem, d) && d.getUTCMonth() + 1 === mo) midMonth.push({ d, run: () => receipt(d, mem, [savingsLine(mem, amount)]) });
    }
    if (y === TODAY.getUTCFullYear() && mo === TODAY.getUTCMonth() + 1 && !isHoliday(TODAY)) {
      for (const idx of [1, 5, 11, 14, 17, 20]) {
        const amount = step(500, 5000, 100);
        midMonth.push({ d: TODAY, run: () => receipt(TODAY, byIdx(idx), [savingsLine(byIdx(idx), amount), shareLine(byIdx(idx), money("100"))]) });
      }
    }

    // Savings withdrawals (signature-verified vouchers) respecting lien and the 20 BDT floor.
    for (const mem of members) {
      if (!chance(0.12)) continue;
      const d = workingDay(utcDate(y, mo, randInt(12, 26)));
      if (d.getTime() > TODAY.getTime() || d.getUTCMonth() + 1 !== mo || !isActive(mem, d)) continue;
      const wanted = step(1000, 15000, 100);
      midMonth.push({ d, run: () => {
        const sv = savings.get(mem.id)!;
        const max = savingsMaxWithdrawable({ currentBalance: sv.balance, lienLockedAmount: sv.lien, unpaidDepositFine: 0 });
        const amount = Decimal.min(max, wanted).div(100).floor().mul(100);
        if (amount.lt(500)) return;
        voucher({ date: d, type: "SAVINGS_WITHDRAWAL", member: mem, targetAccountId: sv.id, payee: mem.nameEn, amount, debitGl: "2020",
          narration: `Savings withdrawal from ${sv.accountNumber} (specimen signature verified)`,
          post: (no, jv, actor) => { sv.balance = sv.balance.minus(amount); book.snapshot(sv.id, d, sv.balance);
            subRow(d, no, "SAVINGS_WITHDRAWAL", mem.id, "SAVINGS", sv.id, sv.accountNumber, null, amount, ZERO, sv.balance, actor, jv, "CASH", "Specimen signature verified"); } });
      } });
    }
    midMonth.sort((a, b) => a.d.getTime() - b.d.getTime()).forEach((e) => e.run()); // stable: same-day keeps draw order

    // Office expenses & bank interest.
    const expDay = workingDay(utcDate(y, mo, 26));
    if (expDay.getTime() <= TODAY.getTime() && expDay.getUTCMonth() + 1 === mo) {
      voucher({ date: expDay, type: "OFFICE_EXPENSE", payee: "Staff payroll", amount: money("45000"), debitGl: "5040", mode: "BANK_TRANSFER", narration: `Staff salaries & allowances ${String(mo).padStart(2, "0")}-${y}` });
      voucher({ date: expDay, type: "OFFICE_EXPENSE", payee: "Office landlord & utilities", amount: step(11000, 14000, 100), debitGl: "5050", narration: `Office rent, electricity & utilities ${String(mo).padStart(2, "0")}-${y}` });
      voucher({ date: expDay, type: "OFFICE_EXPENSE", payee: "SMS gateway & IT vendor", amount: money("1500"), debitGl: "5080", narration: "SMS gateway & software maintenance" });
      if (mo % 3 === 0) {
        voucher({ date: expDay, type: "OFFICE_EXPENSE", payee: "Stationery supplier", amount: step(2500, 5000, 100), debitGl: "5060", narration: "Passbooks, receipt books & stationery" });
        const bankInterest = step(3500, 6000, 50);
        book.journal(lastDay.getTime() <= TODAY.getTime() ? lastDay : expDay, "MANUAL_JV", null, `Bank interest credited Q${mo / 3}-${y}`,
          [{ gl: "1020", debit: bankInterest }, { gl: "4080", credit: bankInterest }], accountant);
      }
      if (mo === 2) voucher({ date: expDay, type: "OFFICE_EXPENSE", payee: "AGM arrangements", amount: money("25000"), debitGl: "5070", narration: `Annual General Meeting ${y}` });
      if (mo === 9) voucher({ date: expDay, type: "OFFICE_EXPENSE", payee: "Co-operative audit firm", amount: money("15000"), debitGl: "5090", mode: "BANK_TRANSFER", narration: `Statutory audit fee FY ${y - 1}` });
    }
    if (offset === 1) voucher({ date: workingDay(utcDate(y, mo, 15)), type: "BANK_CONTRA", payee: "Dutch-Bangla Bank (operating a/c)", amount: money("1000000"), debitGl: "1020", creditGl: "1010", narration: "Cash deposited to bank" });

    // Bi-annual General Savings interest (June 30 & December 31).
    if ((mo === 6 || mo === 12) && lastDay.getTime() <= TODAY.getTime()) {
      const period = mo === 6 ? "JAN_JUN" as const : "JUL_DEC" as const;
      const periodStart = utcDate(y, mo - 5, 1);
      const postings: { sv: SavingsState; mem: MemberState; interest: Decimal; months: Record<string, string> }[] = [];
      for (const mem of members) {
        const sv = savings.get(mem.id)!;
        if (sv.opened.getTime() > lastDay.getTime()) continue;
        const snaps = [...(book.dailyBalances.get(sv.id) ?? new Map<string, Decimal>()).entries()]
          .filter(([k]) => k >= isoDate(periodStart) && k <= isoDate(lastDay)).map(([date, closingBalance]) => ({ date, closingBalance }));
        const r = halfYearSavingsInterest({ year: y, period, openingBalance: book.balanceOn(sv.id, addDays(periodStart, -1)), snapshots: snaps, annualRatePercent: "6.00" });
        if (r.interestAmount.gt(0)) postings.push({ sv, mem, interest: r.interestAmount, months: r.qualifyingMonths });
      }
      if (postings.length) {
        const total = sum(postings.map((p) => p.interest));
        const jv = book.journal(lastDay, "BIANNUAL_INTEREST", null, `General Savings interest ${period} ${y} @ 6.00%`, [
          { gl: "5010", debit: total },
          ...postings.map((p) => ({ gl: "2020", credit: p.interest, memberId: p.mem.id, subAccountNo: p.sv.accountNumber })),
        ], manager);
        for (const p of postings) {
          p.sv.balance = p.sv.balance.plus(p.interest); book.snapshot(p.sv.id, lastDay, p.sv.balance);
          subRow(lastDay, `INT-${period}-${y}`, "SAVINGS_INTEREST_CREDIT", p.mem.id, "SAVINGS", p.sv.id, p.sv.accountNumber, null, ZERO, p.interest, p.sv.balance, manager, jv, "CASH", `Bi-annual interest ${period} ${y}`);
          savingsInterestRows.push({ savingsAccountId: p.sv.id, fiscalYear: y, halfYearPeriod: period, qualifyingMonths: p.months, annualRateUsed: "6.00", interestAmount: m2(p.interest), postedById: manager, postedAt: book.stamp(lastDay), journalEntryId: jv });
        }
      }
    }
  }

  // ── Fines, missed counters & defaulter status (11th-of-month engine outcome) ─
  const penaltyRows: Prisma.PenaltyAssessmentLogCreateManyInput[] = [];
  const graceOver = (r: { billingYear: number; billingMonth: number }) => effectiveGraceEndDate(r.billingYear, r.billingMonth, isHoliday).getTime() < TODAY.getTime();
  for (const t of terms) {
    const overdue = t.rows.filter((r) => r.amountPaid.isZero() && graceOver(r) && r.dueDate.getTime() >= utcDate(t.start.getUTCFullYear(), t.start.getUTCMonth() + 1, 1).getTime());
    for (const r of overdue) {
      r.fineAssessed = termDepositLateFine({ amountDue: r.amountDue, amountPaid: r.amountPaid, lateFeePerHundred: "2.00" });
      t.unpaidFine = t.unpaidFine.plus(r.fineAssessed);
      penaltyRows.push({ accountId: t.id, accountType: "TERM_DEPOSIT", billingYear: r.billingYear, billingMonth: r.billingMonth, rowCode: "09", penaltyAmount: m2(r.fineAssessed), assessedAt: addDays(effectiveGraceEndDate(r.billingYear, r.billingMonth, isHoliday), 1) });
    }
    t.missed = overdue.length;
  }
  for (const loan of loans) {
    const overdue = loan.rows.filter((r) => r.paidDate === null && graceOver(r));
    for (const r of overdue) {
      r.fineAssessed = loanLateFine({ totalDue: r.totalDue, principalPaid: r.principalPaid, interestPaid: r.interestPaid, fineRatePercent: "2.00" });
      loan.unpaidFine = loan.unpaidFine.plus(r.fineAssessed);
      penaltyRows.push({ accountId: loan.id, accountType: "LOAN", billingYear: r.billingYear, billingMonth: r.billingMonth, rowCode: "06", penaltyAmount: m2(r.fineAssessed), assessedAt: addDays(effectiveGraceEndDate(r.billingYear, r.billingMonth, isHoliday), 1) });
    }
    loan.missed = overdue.length;
  }

  // Release liens on settled loans.
  const guarantorRows: Prisma.LoanGuarantorCreateManyInput[] = [];
  for (const loan of loans) {
    if (loan.settled) {
      const sh = shares.get(loan.memberId)!, sv = savings.get(loan.memberId)!;
      sh.lien = sh.lien.minus(loan.ownPledgeShare); sv.lien = sv.lien.minus(loan.ownPledgeSavings);
      for (const g of loan.guarantors) { shares.get(g.memberId)!.lien = shares.get(g.memberId)!.lien.minus(g.share); savings.get(g.memberId)!.lien = savings.get(g.memberId)!.lien.minus(g.savings); }
    }
    // The borrower's own pledge is a SELF row so lien release knows the share/savings split.
    const self = memberRows.find((r) => r.id === loan.memberId)!;
    const pledges = loan.ownPledgeShare.plus(loan.ownPledgeSavings).gt(0)
      ? [{ memberId: loan.memberId, name: self.fullNameEn, phone: self.mobileNumber, share: loan.ownPledgeShare, savings: loan.ownPledgeSavings, relationship: "SELF" }, ...loan.guarantors]
      : loan.guarantors;
    for (const g of pledges) {
      guarantorRows.push({ loanAccountId: loan.id, guarantorMemberId: g.memberId, guarantorName: g.name, guarantorPhone: g.phone, relationship: g.relationship,
        pledgedShareAmount: m2(g.share), pledgedSavingsAmt: m2(g.savings), isLienActive: !loan.settled, releasedAt: loan.settled, createdAt: loan.disbursed });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 4. SELF-CHECKS — abort before writing anything if the books do not balance
  // ═══════════════════════════════════════════════════════════════════════
  const dr = sum(book.journalLines.map((l) => l.debit as string));
  const cr = sum(book.journalLines.map((l) => l.credit as string));
  if (!dr.eq(cr)) throw new Error(`TRIAL_BALANCE_MISMATCH: Dr ${dr} ≠ Cr ${cr}`);
  const catTotal = (cat: string) => sum(CHART_OF_ACCOUNTS.filter((a) => a.category === cat).map((a) => book.glBalance.get(a.code)!));
  const lhs = catTotal("ASSET");
  const rhs = catTotal("LIABILITY").plus(catTotal("EQUITY")).plus(catTotal("REVENUE")).minus(catTotal("EXPENSE"));
  if (!lhs.eq(rhs)) throw new Error(`ACCOUNTING_EQUATION_BROKEN: Assets ${lhs} ≠ L+E+Surplus ${rhs}`);
  for (const code of ["1010", "1020", "1030"]) if (book.glBalance.get(code)!.isNegative()) throw new Error(`NEGATIVE_CASH_${code}`);
  const glVsSub: [string, Decimal][] = [
    ["2010", sum([...shares.values()].map((s) => s.balance))],
    ["2020", sum([...savings.values()].map((s) => s.balance))],
    ["2030", sum(terms.filter((t) => t.schemeType === "MONTHLY_SAVINGS_SCHEME").map((t) => t.principal))],
    ["2035", sum(terms.filter((t) => t.schemeType === "CHILD_EDUCATION_SAVINGS").map((t) => t.principal))],
    ["2040", sum(fdrs.filter((f) => f.start.getTime() <= TODAY.getTime()).map((f) => f.principal))],
    ["1040", sum(loans.filter((l) => l.loanType !== "FDR_BACKED_LOAN").map((l) => l.outstanding))],
    ["1045", sum(loans.filter((l) => l.loanType === "FDR_BACKED_LOAN").map((l) => l.outstanding))],
  ];
  for (const [code, subTotal] of glVsSub) if (!book.glBalance.get(code)!.eq(subTotal)) throw new Error(`GL_SUBLEDGER_MISMATCH ${code}: GL ${book.glBalance.get(code)} ≠ sub-ledger ${subTotal}`);
  for (const s of [...shares.values(), ...savings.values()]) if (s.lien.gt(s.balance) || s.lien.isNegative()) throw new Error(`LIEN_OUT_OF_RANGE ${s.accountNumber}`);

  // ═══════════════════════════════════════════════════════════════════════
  // 5. PERSIST (single transaction)
  // ═══════════════════════════════════════════════════════════════════════
  const chunked = async <T>(rows: T[], insert: (data: T[]) => Promise<unknown>) => { for (let i = 0; i < rows.length; i += 1000) await insert(rows.slice(i, i + 1000)); };
  const status = (missed: number) => (missed >= 3 ? "DEFAULTER" : "ACTIVE") as "DEFAULTER" | "ACTIVE";

  await prisma.$transaction(async (tx) => {
    await chunked(memberRows, (d) => tx.member.createMany({ data: d }));
    await chunked(nomineeRows, (d) => tx.nominee.createMany({ data: d }));
    await tx.shareAccount.createMany({ data: [...shares.values()].map((s) => ({
      id: s.id, memberId: s.memberId, accountNumber: s.accountNumber, totalShares: s.balance.div(100).floor().toNumber(),
      totalBalance: m2(s.balance), lienLockedAmount: m2(s.lien), lastDepositDate: s.lastDeposit, createdAt: s.opened })) });
    await tx.savingsAccount.createMany({ data: [...savings.values()].map((s) => ({
      id: s.id, memberId: s.memberId, accountNumber: s.accountNumber, currentBalance: m2(s.balance), lienLockedAmount: m2(s.lien), interestRate: "6.00", openedDate: s.opened, createdAt: s.opened })) });
    await tx.termDepositAccount.createMany({ data: terms.map((t) => ({
      id: t.id, memberId: t.memberId, accountNumber: t.accountNumber, productConfigId: t.productConfigId, schemeType: t.schemeType, tenureYears: t.tenureYears,
      monthlyInstallment: m2(t.installment), totalInstallments: t.total, paidInstallmentsCount: t.rows.filter((r) => r.paidDate).length,
      consecutiveMissedCount: t.missed, principalDeposited: m2(t.principal), bonusAmount: m2(t.bonus), expectedMaturityAmount: m2(t.expectedMaturity),
      unpaidLateFine: m2(t.unpaidFine), childFullName: t.child?.name, childDateOfBirth: t.child?.dob, childAgeDaysAtEnroll: t.child?.ageDays,
      birthCertOrSchoolDocUrl: t.child?.docUrl, startDate: t.start, maturityDate: addMonths(t.start, t.total), status: status(t.missed), createdAt: t.start })) });
    await chunked(terms.flatMap((t) => t.rows.map((r) => ({
      termDepositAccountId: t.id, installmentNo: r.installmentNo, billingYear: r.billingYear, billingMonth: r.billingMonth, dueDate: r.dueDate,
      amountDue: m2(r.amountDue), amountPaid: m2(r.amountPaid), fineAssessed: m2(r.fineAssessed), isPaid: r.paidDate !== null, paidDate: r.paidDate,
      status: (r.paidDate ? "PAID" : r.fineAssessed.gt(0) ? "OVERDUE" : "PENDING") as "PAID" | "OVERDUE" | "PENDING" }))), (d) => tx.termInstallmentSchedule.createMany({ data: d }));
    await tx.fdrAccount.createMany({ data: fdrs.filter((f) => f.start.getTime() <= TODAY.getTime()).map((f) => ({
      id: f.id, memberId: f.memberId, accountNumber: f.accountNumber, principalAmount: m2(f.principal), tenureMonths: f.tenure, interestRate: f.rate,
      payoutMode: "AT_MATURITY" as const, maturityAmount: m2(f.maturity), lienLockedForLoan: f.lien, startDate: f.start, maturityDate: addMonths(f.start, f.tenure),
      status: (f.lien ? "LIEN_LOCKED" : "ACTIVE") as "LIEN_LOCKED" | "ACTIVE", createdAt: f.start })) });
    await tx.loanAccount.createMany({ data: loans.map((l) => ({
      id: l.id, memberId: l.memberId, accountNumber: l.accountNumber, loanType: l.loanType, backedByFdrId: l.backedByFdrId,
      principalApproved: m2(l.principal), principalDisbursed: m2(l.principal), blockedSavingsLinkAmt: m2(l.ownPledgeShare.plus(l.ownPledgeSavings)),
      principalPaid: m2(l.principalPaid), principalOutstanding: m2(l.outstanding), interestRate: l.rate, interestMethod: l.method,
      totalExpectedInterest: m2(l.totalInterest), interestPaid: m2(l.interestPaid), unpaidLoanFine: m2(l.unpaidFine), lppfContributionPaid: m2(l.lppf),
      tenureMonths: l.tenure, totalInstallments: l.tenure, monthlyInstallmentAmt: m2(l.installment), paidInstallmentsCount: l.rows.filter((r) => r.paidDate).length,
      consecutiveMissedCount: l.missed, applicationDate: addDays(l.disbursed, -7), approvedAt: addDays(l.disbursed, -2), approvedById: manager,
      disbursementDate: l.disbursed, maturityDate: l.rows[l.rows.length - 1]!.dueDate, settledDate: l.settled,
      lifecycleStatus: (l.settled ? "SETTLED" : l.missed >= 3 ? "DEFAULTER" : l.missed > 0 ? "OVERDUE" : "ACTIVE") as "SETTLED" | "DEFAULTER" | "OVERDUE" | "ACTIVE",
      status: (l.settled ? "CLOSED" : status(l.missed)) as "CLOSED" | "DEFAULTER" | "ACTIVE", purpose: l.purpose, createdAt: addDays(l.disbursed, -7) })) });
    await tx.loanGuarantor.createMany({ data: guarantorRows });
    await chunked(loans.flatMap((l) => l.rows.map((r) => ({
      loanAccountId: l.id, installmentNo: r.installmentNo, billingYear: r.billingYear, billingMonth: r.billingMonth, dueDate: r.dueDate,
      principalDue: m2(r.principalDue), interestDue: m2(r.interestDue), totalDue: m2(r.totalDue), principalPaid: m2(r.principalPaid), interestPaid: m2(r.interestPaid),
      fineAssessed: m2(r.fineAssessed), isPaid: r.paidDate !== null, paidDate: r.paidDate,
      status: (r.paidDate ? "PAID" : r.fineAssessed.gt(0) ? "OVERDUE" : "PENDING") as "PAID" | "OVERDUE" | "PENDING" }))), (d) => tx.loanRepaymentSchedule.createMany({ data: d }));
    const ls = lease as LeaseState | null;
    if (ls) {
      const sc = ls.schedule;
      await tx.leaseAccount.create({ data: {
        id: ls.id, leaseNumber: ls.leaseNumber, memberId: ls.memberId, assetName: ls.asset.name, assetCategory: ls.asset.category,
        serialOrChassisNo: ls.asset.serial, registrationNo: ls.asset.reg, vendorName: ls.asset.vendor, assetCost: m2(ls.asset.cost), downPayment: m2(ls.asset.down),
        netFinancedAmount: m2(sc.netFinancedAmount), totalMarkupProfit: m2(sc.totalMarkupProfit), totalLeaseValue: m2(sc.totalLeaseValue),
        buyoutResidualAmount: m2(sc.buyoutResidualAmount), rentalAmount: m2(sc.rentalAmount), totalRentals: sc.rows.length, paidRentalsCount: ls.paidCount,
        totalPaid: m2(ls.totalPaid), principalRecovered: m2(ls.principalRecovered), profitEarned: m2(ls.profitEarned),
        outstandingBalance: m2(sc.totalLeaseValue.minus(ls.totalPaid)), lifecycleStatus: "ACTIVE", disbursedAt: ls.disbursed,
        maturityDate: sc.rows[sc.rows.length - 1]!.dueDate, approvedById: manager, createdAt: ls.disbursed,
        rentalSchedule: { create: sc.rows.map((r, k) => ({
          installmentNo: r.installmentNo, dueDate: r.dueDate, expectedPrincipal: m2(r.expectedPrincipal), expectedProfit: m2(r.expectedProfit),
          expectedTotal: m2(r.expectedTotal), paidAmount: m2(k < ls.paidCount ? r.expectedTotal : ZERO), status: k < ls.paidCount ? "PAID" : "PENDING" })) },
      } });
    }
    await chunked(book.journals, (d) => tx.journalEntry.createMany({ data: d }));
    await chunked(book.journalLines, (d) => tx.journalLine.createMany({ data: d }));
    await chunked(book.receipts, (d) => tx.collectionReceipt.createMany({ data: d }));
    await chunked(book.receiptLines, (d) => tx.receiptLineItem.createMany({ data: d }));
    await chunked(book.vouchers, (d) => tx.paymentVoucher.createMany({ data: d }));
    await chunked(book.subLedger, (d) => tx.subLedgerTransaction.createMany({ data: d }));
    await chunked([...book.dailyBalances.entries()].flatMap(([savingsAccountId, map]) => [...map.entries()].map(([d, b]) => ({
      savingsAccountId, balanceDate: new Date(`${d}T00:00:00Z`), closingBalance: m2(b) }))), (d) => tx.savingsDailyBalance.createMany({ data: d }));
    await tx.savingsInterestPosting.createMany({ data: savingsInterestRows });
    await tx.penaltyAssessmentLog.createMany({ data: penaltyRows });
    for (const [code, bal] of book.glBalance) await tx.glAccount.update({ where: { code }, data: { currentBalance: m2(bal) } });
    await tx.systemSetting.update({ where: { id: "default" }, data: { nextReceiptNumber: book.nextReceiptNo, nextVoucherNumber: book.nextVoucherNo } });
  }, { timeout: 180_000, maxWait: 30_000 });

  return {
    members: members.length, receipts: book.receipts.length, vouchers: book.vouchers.length, journals: book.journals.length,
    subLedger: book.subLedger.length, loans: loans.length, terms: terms.length, fdrs: fdrs.filter((f) => f.start.getTime() <= TODAY.getTime()).length,
    defaulters: terms.filter((t) => t.missed >= 3).length + loans.filter((l) => l.missed >= 3).length,
    cashInHand: book.glBalance.get("1010")!.toFixed(2), bank: book.glBalance.get("1020")!.toFixed(2),
  };
}

// ═══════════════════════════════════════════════════════════════════════════
async function main() {
  const isProd = process.env.NODE_ENV === "production";
  const staffPassword = process.env.SEED_STAFF_PASSWORD ?? (isProd ? "" : "Cmccul@2026");
  const staffPin = process.env.SEED_STAFF_PIN ?? (isProd ? "" : "246810");
  if (staffPassword.length < 10) throw new Error("SEED_STAFF_PASSWORD must be set (min 10 chars) when seeding production");
  if (!/^\d{6}$/.test(staffPin)) throw new Error("SEED_STAFF_PIN must be exactly 6 digits");

  console.log(`Seeding CMCCUL reference data (today = ${isoDate(TODAY)}) …`);
  const ctx = await seedReferenceData(staffPassword, staffPin);

  const existingMembers = await prisma.member.count();
  if (existingMembers > 0) {
    console.log(`Sample portfolio skipped: ${existingMembers} members already exist.`);
  } else if (isProd && process.env.SEED_SAMPLE_DATA !== "true") {
    console.log("Sample portfolio skipped in production (set SEED_SAMPLE_DATA=true to force).");
  } else {
    const stats = await seedSamplePortfolio(ctx);
    console.log("Sample portfolio:", stats);
  }

  console.log("\nStaff accounts (change these passwords immediately):");
  console.table(STAFF.map((s) => ({ username: s.username, role: s.role })));
  if (!process.env.SEED_STAFF_PASSWORD) console.log(`Default password: ${staffPassword}   Default Security PIN: ${staffPin}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
