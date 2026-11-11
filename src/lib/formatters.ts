import { money, round2, type MoneyInput } from "@/lib/money";

export type Lang = "en" | "bn";

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

/** Converts Bengali digits (০–৯, U+09E6–U+09EF) to ASCII 0–9. Everything else is untouched. */
export function normalizeBengaliDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6));
}

export function toBengaliDigits(input: string): string {
  return input.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]!);
}

/** Groups an unsigned integer string South-Asian style: 1250000 -> 12,50,000. */
export function groupLakhCrore(intDigits: string): string {
  if (intDigits.length <= 3) return intDigits;
  const last3 = intDigits.slice(-3);
  const rest = intDigits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${last3}`;
}

/**
 * Formats BDT with Lakh/Crore grouping: `৳ 12,50,000.00` / `৳ ১২,৫০,০০০.০০`.
 * Negative amounts render as `-৳ 1,000.00`.
 */
export function formatBdt(
  amount: MoneyInput,
  lang: Lang = "en",
  opts: { symbol?: boolean } = {},
): string {
  const value = round2(amount);
  const [intPart, frac] = value.abs().toFixed(2).split(".") as [string, string];
  let body = `${groupLakhCrore(intPart)}.${frac}`;
  if (opts.symbol !== false) body = `৳ ${body}`;
  if (value.isNegative() && !value.isZero()) body = `-${body}`;
  return lang === "bn" ? toBengaliDigits(body) : body;
}

/** Parses user-typed amount text (Bengali digits, commas, ৳) into a Decimal. */
export function parseAmountInput(text: string): ReturnType<typeof money> {
  const cleaned = normalizeBengaliDigits(text).replace(/[৳,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) throw new TypeError(`INVALID_AMOUNT: "${text}"`);
  return money(cleaned);
}

const dhakaParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/**
 * Formats a date strictly as DD-MM-YYYY in Asia/Dhaka.
 * `@db.Date` values (UTC midnight) render as the same calendar day since Dhaka is UTC+6.
 */
export function formatDateBd(date: Date | string, lang: Lang = "en"): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) throw new RangeError(`INVALID_DATE: ${String(date)}`);
  const parts = Object.fromEntries(dhakaParts.formatToParts(d).map((p) => [p.type, p.value]));
  const out = `${parts.day}-${parts.month}-${parts.year}`;
  return lang === "bn" ? toBengaliDigits(out) : out;
}

/** Parses DD-MM-YYYY (ASCII or Bengali digits) into a UTC-midnight date-only Date. */
export function parseDateBd(text: string): Date {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(normalizeBengaliDigits(text.trim()));
  if (!m) throw new RangeError(`INVALID_DATE_FORMAT: expected DD-MM-YYYY, got "${text}"`);
  const [, dd, mm, yyyy] = m.map(Number) as [number, number, number, number];
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (d.getUTCFullYear() !== yyyy || d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd) {
    throw new RangeError(`INVALID_CALENDAR_DATE: "${text}"`);
  }
  return d;
}
