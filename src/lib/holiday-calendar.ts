import { addDays, utcDate } from "@/lib/interest-calculator";

export interface HolidayDef {
  date: Date;
  titleEn: string;
  titleBn: string;
}

/** Western (Gregorian) Easter Sunday — Meeus/Jones/Butcher algorithm. */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utcDate(year, month, day);
}

// Eid dates depend on moon sighting. These are the expected Bangladesh dates and must be
// confirmed against the government gazette each year in Settings → Holiday Calendar.
const EID_DATES: Record<number, { fitr: string; adha: string }> = {
  2025: { fitr: "2025-03-31", adha: "2025-06-07" },
  2026: { fitr: "2026-03-21", adha: "2026-05-27" },
  2027: { fitr: "2027-03-10", adha: "2027-05-17" },
};

/** Major Bangladesh public and Christian holidays for a year. Fridays are handled separately. */
export function bangladeshHolidays(year: number): HolidayDef[] {
  const easter = easterSunday(year);
  const list: HolidayDef[] = [
    { date: utcDate(year, 2, 21), titleEn: "Shaheed Day & International Mother Language Day", titleBn: "শহীদ দিবস ও আন্তর্জাতিক মাতৃভাষা দিবস" },
    { date: utcDate(year, 3, 26), titleEn: "Independence Day", titleBn: "স্বাধীনতা দিবস" },
    { date: utcDate(year, 4, 14), titleEn: "Pohela Boishakh (Bengali New Year)", titleBn: "পহেলা বৈশাখ" },
    { date: utcDate(year, 5, 1), titleEn: "May Day", titleBn: "মে দিবস" },
    { date: utcDate(year, 12, 16), titleEn: "Victory Day", titleBn: "বিজয় দিবস" },
    { date: utcDate(year, 12, 25), titleEn: "Christmas Day", titleBn: "বড়দিন" },
    { date: addDays(easter, -2), titleEn: "Good Friday", titleBn: "পুণ্য শুক্রবার" },
    { date: easter, titleEn: "Easter Sunday", titleBn: "ইস্টার সানডে" },
  ];
  const eid = EID_DATES[year];
  if (eid) {
    const fitr = new Date(`${eid.fitr}T00:00:00Z`);
    const adha = new Date(`${eid.adha}T00:00:00Z`);
    list.push(
      { date: fitr, titleEn: "Eid-ul-Fitr", titleBn: "ঈদুল ফিতর" },
      { date: addDays(fitr, 1), titleEn: "Eid-ul-Fitr Holiday", titleBn: "ঈদুল ফিতরের ছুটি" },
      { date: adha, titleEn: "Eid-ul-Adha", titleBn: "ঈদুল আযহা" },
      { date: addDays(adha, 1), titleEn: "Eid-ul-Adha Holiday", titleBn: "ঈদুল আযহার ছুটি" },
    );
  }
  return list.sort((x, y) => x.date.getTime() - y.date.getTime());
}
