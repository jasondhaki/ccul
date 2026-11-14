import { Decimal, money, type MoneyInput } from "@/lib/money";

/** Canonical CoA (docs/database_and_ledger_schema.md §3). Seeded into GlAccount. */
export type GlCategory = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";

export interface GlAccountDef {
  code: string;
  nameEn: string;
  nameBn: string;
  category: GlCategory;
}

export const CHART_OF_ACCOUNTS: readonly GlAccountDef[] = [
  { code: "1010", nameEn: "Cash in Hand (Main Vault)", nameBn: "হাতে নগদ (ক্যাশ তহবিল)", category: "ASSET" },
  { code: "1020", nameEn: "Cash at Bank (Operating Accounts)", nameBn: "ব্যাংক জমা (চলতি ও সঞ্চয়ী হিসাব)", category: "ASSET" },
  { code: "1030", nameEn: "MFS Merchant Wallet (bKash/Nagad)", nameBn: "মোবাইল ব্যাংকিং (বিকাশ/নগদ)", category: "ASSET" },
  { code: "1040", nameEn: "Member Loans Receivable (General/DPS/CESS)", nameBn: "সদস্যদের নিকট ঋণ পাওনা (সাধারণ ও প্রকল্প)", category: "ASSET" },
  { code: "1045", nameEn: "FDR-Backed Loans Receivable", nameBn: "স্থায়ী আমানত (FDR) ঋণ পাওনা", category: "ASSET" },
  { code: "1050", nameEn: "Asset Lease / Hire Purchase Receivable", nameBn: "ইজারা ও এইচপি বাবদ পাওনা", category: "ASSET" },
  { code: "1060", nameEn: "Accrued Fines & Penalties Receivable", nameBn: "বকেয়া জরিমানা প্রাপ্য হিসাব", category: "ASSET" },
  { code: "1080", nameEn: "Office Furniture, Computers & Equipment", nameBn: "অফিস আসবাবপত্র ও কম্পিউটার", category: "ASSET" },
  { code: "2010", nameEn: "Member Share Capital", nameBn: "সদস্য শেয়ার মূলধন", category: "LIABILITY" },
  { code: "2020", nameEn: "Member General Savings Liability", nameBn: "সাধারণ সঞ্চয় আমানত তহবিল", category: "LIABILITY" },
  { code: "2030", nameEn: "DPS (Monthly Savings Scheme) Liability", nameBn: "ডিপিএস (মাসিক সঞ্চয় প্রকল্প) তহবিল", category: "LIABILITY" },
  { code: "2035", nameEn: "Child Education Savings (CESS) Liability", nameBn: "শিশু শিক্ষা সঞ্চয়ী প্রকল্প তহবিল", category: "LIABILITY" },
  { code: "2040", nameEn: "Fixed Deposit (FDR) Liability", nameBn: "স্থায়ী আমানত (FDR) তহবিল", category: "LIABILITY" },
  { code: "2050", nameEn: "Loan Protection Plan Fund (LPPF) Reserve", nameBn: "লোন নিরাপত্তা তহবিল (LPPF)", category: "LIABILITY" },
  { code: "2060", nameEn: "Samiti Development Fund", nameBn: "সমিতি উন্নয়ন তহবিল", category: "LIABILITY" },
  { code: "2070", nameEn: "Member Education & Welfare Fund", nameBn: "শিক্ষা ও কল্যাণ তহবিল", category: "LIABILITY" },
  { code: "2080", nameEn: "Co-operative Development Fund (Statutory 3%)", nameBn: "সমবায় উন্নয়ন তহবিল (সংবিধিবদ্ধ ৩%)", category: "LIABILITY" },
  { code: "2090", nameEn: "Dividend Payable to Members", nameBn: "প্রদেয় লভ্যাংশ তহবিল", category: "LIABILITY" },
  { code: "3010", nameEn: "Statutory Reserve Fund (15% Mandatory)", nameBn: "সংবিধিবদ্ধ সংরক্ষিত তহবিল (১৫%)", category: "EQUITY" },
  { code: "3020", nameEn: "Retained Earnings / General Reserve", nameBn: "পুঞ্জীভূত নিট উদ্বৃত্ত / সাধারণ সঞ্চিতি", category: "EQUITY" },
  { code: "4010", nameEn: "Loan Interest & Service Charge Income", nameBn: "ঋণের সুদ ও সেবা মূল্য আয়", category: "REVENUE" },
  { code: "4015", nameEn: "FDR-Backed Loan Interest Income", nameBn: "স্থায়ী আমানত ঋণের সুদ আয়", category: "REVENUE" },
  { code: "4018", nameEn: "Asset Lease Markup / Rental Profit Income", nameBn: "ইজারা মুনাফা ও ভাড়া আয়", category: "REVENUE" },
  { code: "4020", nameEn: "Share Fine Income", nameBn: "শেয়ারের জরিমানা আয়", category: "REVENUE" },
  { code: "4030", nameEn: "Loan Late Fee / Fine Income", nameBn: "ঋণের জরিমানা আয়", category: "REVENUE" },
  { code: "4040", nameEn: "Deposit / Savings Late Fee Income", nameBn: "সঞ্চয় ও প্রকল্পের জরিমানা আয়", category: "REVENUE" },
  { code: "4050", nameEn: "Admission & Loan Form Sales Income", nameBn: "ভর্তি ফি, ভর্তি ফরম ও লোন ফরম বিক্রি আয়", category: "REVENUE" },
  { code: "4060", nameEn: "Passbook & General Form Fee Income", nameBn: "পাশ বই ও ফরম বিক্রি আয়", category: "REVENUE" },
  { code: "4065", nameEn: "Duplicate Passbook & ID Card Income", nameBn: "ডুপ্লিকেট পাশ বই ও আইডি কার্ড ফি আয়", category: "REVENUE" },
  { code: "4070", nameEn: "Cheque Book Fee Income", nameBn: "চেক বই ফি আয়", category: "REVENUE" },
  { code: "4080", nameEn: "Bank Interest & Investment Income", nameBn: "ব্যাংক সুদ ও বিনিয়োগ হতে আয়", category: "REVENUE" },
  { code: "4090", nameEn: "Miscellaneous Operating Income", nameBn: "বিবিধ/অন্যান্য আয়", category: "REVENUE" },
  { code: "5010", nameEn: "General Savings Interest Expense", nameBn: "সাধারণ সঞ্চয় সুদ খরচ", category: "EXPENSE" },
  { code: "5020", nameEn: "DPS Interest & Bonus Expense", nameBn: "ডিপিএস সুদ ও বোনাস খরচ", category: "EXPENSE" },
  { code: "5025", nameEn: "CESS Interest & Bonus Expense", nameBn: "শিশু শিক্ষা সঞ্চয় প্রকল্পের সুদ ও বোনাস খরচ", category: "EXPENSE" },
  { code: "5030", nameEn: "Fixed Deposit (FDR) Interest Expense", nameBn: "স্থায়ী আমানত (FDR) সুদ খরচ", category: "EXPENSE" },
  { code: "5035", nameEn: "Early Settlement Loan Interest Rebate", nameBn: "ঋণ আগাম পরিশোধ সুদ মওকুফ", category: "EXPENSE" },
  { code: "5040", nameEn: "Staff Salaries & Allowances", nameBn: "কর্মকর্তা ও কর্মচারীদের বেতন-ভাতা", category: "EXPENSE" },
  { code: "5050", nameEn: "Office Rent, Electricity & Utilities", nameBn: "অফিস ভাড়া, বিদ্যুৎ ও ইউটিলিটি খরচ", category: "EXPENSE" },
  { code: "5060", nameEn: "Printing, Passbooks, Receipts & Stationery", nameBn: "ছাপা, পাশবই, রশিদ ও স্টেশনারি খরচ", category: "EXPENSE" },
  { code: "5070", nameEn: "AGM, Committee Meeting & Entertainment Expense", nameBn: "বার্ষিক সাধারণ সভা (AGM) ও আপ্যায়ন খরচ", category: "EXPENSE" },
  { code: "5080", nameEn: "SMS Gateway, Software & IT Maintenance", nameBn: "এসএমএস, সফটওয়্যার ও আইটি রক্ষণাবেক্ষণ খরচ", category: "EXPENSE" },
  { code: "5090", nameEn: "Audit Fee & Miscellaneous Expense", nameBn: "অডিট ফি ও বিবিধ অফিস খরচ", category: "EXPENSE" },
];

const BY_CODE = new Map(CHART_OF_ACCOUNTS.map((a) => [a.code, a]));

export function getGlAccount(code: string): GlAccountDef {
  const acc = BY_CODE.get(code);
  if (!acc) throw new RangeError(`UNKNOWN_GL_ACCOUNT: ${code}`);
  return acc;
}

export function isDebitNormal(category: GlCategory): boolean {
  return category === "ASSET" || category === "EXPENSE";
}

/**
 * GlAccount.currentBalance is kept in the account's normal-balance sign:
 * ASSET/EXPENSE = Σdebit − Σcredit; LIABILITY/EQUITY/REVENUE = Σcredit − Σdebit.
 */
export function glBalanceDelta(category: GlCategory, debit: MoneyInput, credit: MoneyInput): Decimal {
  const d = money(debit);
  const c = money(credit);
  return isDebitNormal(category) ? d.minus(c) : c.minus(d);
}
