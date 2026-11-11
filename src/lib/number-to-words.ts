import { round2, type MoneyInput } from "@/lib/money";

// South-Asian scale: Crore (10^7) / Lakh (10^5) / Thousand / Hundred.

const EN_ONES = [
  "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const EN_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

// Bengali numerals 0–99 are irregular and must be spelled individually.
const BN_0_99 = [
  "শূন্য", "এক", "দুই", "তিন", "চার", "পাঁচ", "ছয়", "সাত", "আট", "নয়",
  "দশ", "এগারো", "বারো", "তেরো", "চৌদ্দ", "পনেরো", "ষোলো", "সতেরো", "আঠারো", "উনিশ",
  "বিশ", "একুশ", "বাইশ", "তেইশ", "চব্বিশ", "পঁচিশ", "ছাব্বিশ", "সাতাশ", "আটাশ", "ঊনত্রিশ",
  "ত্রিশ", "একত্রিশ", "বত্রিশ", "তেত্রিশ", "চৌত্রিশ", "পঁয়ত্রিশ", "ছত্রিশ", "সাঁইত্রিশ", "আটত্রিশ", "ঊনচল্লিশ",
  "চল্লিশ", "একচল্লিশ", "বিয়াল্লিশ", "তেতাল্লিশ", "চুয়াল্লিশ", "পঁয়তাল্লিশ", "ছেচল্লিশ", "সাতচল্লিশ", "আটচল্লিশ", "ঊনপঞ্চাশ",
  "পঞ্চাশ", "একান্ন", "বাহান্ন", "তিপ্পান্ন", "চুয়ান্ন", "পঞ্চান্ন", "ছাপ্পান্ন", "সাতান্ন", "আটান্ন", "ঊনষাট",
  "ষাট", "একষট্টি", "বাষট্টি", "তেষট্টি", "চৌষট্টি", "পঁয়ষট্টি", "ছেষট্টি", "সাতষট্টি", "আটষট্টি", "ঊনসত্তর",
  "সত্তর", "একাত্তর", "বাহাত্তর", "তিয়াত্তর", "চুয়াত্তর", "পঁচাত্তর", "ছিয়াত্তর", "সাতাত্তর", "আটাত্তর", "ঊনআশি",
  "আশি", "একাশি", "বিরাশি", "তিরাশি", "চুরাশি", "পঁচাশি", "ছিয়াশি", "সাতাশি", "অষ্টআশি", "ঊননব্বই",
  "নব্বই", "একানব্বই", "বিরানব্বই", "তিরানব্বই", "চুরানব্বই", "পঁচানব্বই", "ছিয়ানব্বই", "সাতানব্বই", "আটানব্বই", "নিরানব্বই",
];

export const __BN_0_99_LENGTH = BN_0_99.length; // exposed for the table-integrity test

function en0to99(n: number): string {
  if (n < 20) return EN_ONES[n]!;
  const t = EN_TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${t} ${EN_ONES[n % 10]!}` : t;
}

function en0to999(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${EN_ONES[h]!} Hundred`);
  if (r) parts.push(en0to99(r));
  return parts.join(" ");
}

function bn0to999(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${BN_0_99[h]!}শত`);
  if (r) parts.push(BN_0_99[r]!);
  return parts.join(" ");
}

/** Spells a non-negative integer (as bigint) using Crore/Lakh/Thousand/Hundred. */
function spellInteger(n: bigint, lang: "en" | "bn"): string {
  if (n === BigInt(0)) return lang === "en" ? "Zero" : BN_0_99[0]!;
  const small = lang === "en" ? en0to999 : bn0to999;
  const units = lang === "en"
    ? { crore: "Crore", lakh: "Lakh", thousand: "Thousand" }
    : { crore: "কোটি", lakh: "লক্ষ", thousand: "হাজার" };

  const parts: string[] = [];
  const crore = n / BigInt(10_000_000);
  let rest = Number(n % BigInt(10_000_000));
  // Amounts of 100+ crore recurse: "One Hundred Twenty Crore".
  if (crore > BigInt(0)) parts.push(`${spellInteger(crore, lang)} ${units.crore}`);
  const lakh = Math.floor(rest / 100_000);
  rest %= 100_000;
  const thousand = Math.floor(rest / 1000);
  rest %= 1000;
  if (lakh) parts.push(`${small(lakh)} ${units.lakh}`);
  if (thousand) parts.push(`${small(thousand)} ${units.thousand}`);
  if (rest) parts.push(small(rest));
  return parts.join(" ");
}

function split(amount: MoneyInput): { taka: bigint; poisha: number } {
  const value = round2(amount);
  if (value.isNegative()) throw new RangeError("NEGATIVE_AMOUNT_IN_WORDS");
  const [t, p] = value.toFixed(2).split(".") as [string, string];
  return { taka: BigInt(t), poisha: Number(p) };
}

/** "Three Thousand Two Hundred Forty Taka Only" / "... Taka and Fifty Poisha Only" */
export function amountInWordsEn(amount: MoneyInput): string {
  const { taka, poisha } = split(amount);
  const takaWords = `${spellInteger(taka, "en")} Taka`;
  return poisha ? `${takaWords} and ${en0to99(poisha)} Poisha Only` : `${takaWords} Only`;
}

/** "তিন হাজার দুইশত চল্লিশ টাকা মাত্র" / "... টাকা পঞ্চাশ পয়সা মাত্র" */
export function amountInWordsBn(amount: MoneyInput): string {
  const { taka, poisha } = split(amount);
  const takaWords = `${spellInteger(taka, "bn")} টাকা`;
  return poisha ? `${takaWords} ${BN_0_99[poisha]!} পয়সা মাত্র` : `${takaWords} মাত্র`;
}

export function amountInWords(amount: MoneyInput): { en: string; bn: string } {
  return { en: amountInWordsEn(amount), bn: amountInWordsBn(amount) };
}
