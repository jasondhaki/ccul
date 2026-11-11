import { describe, expect, it } from "vitest";
import { Decimal, fromPoisha, money, round2, sum, toDbMoney, toPoisha } from "@/lib/money";
import {
  formatBdt,
  formatDateBd,
  normalizeBengaliDigits,
  parseAmountInput,
  parseDateBd,
} from "@/lib/formatters";
import { __BN_0_99_LENGTH, amountInWordsBn, amountInWordsEn } from "@/lib/number-to-words";
import {
  earlySettlementQuote,
  effectiveGraceEndDate,
  fdrInterest,
  generateDueDates,
  generateLeaseSchedule,
  generateLoanSchedule,
  generateTermInstallmentSchedule,
  halfYearSavingsInterest,
  loanLateFine,
  makeHolidayChecker,
  monthlyInterestAccrual,
  savingsMaxWithdrawable,
  scanSavingsMonth,
  termDepositLateFine,
  termMaturity,
  termMaturityCompound,
  termPrematureEncashment,
  utcDate,
  validateCessChildAge,
  assertValidTermTenure,
} from "@/lib/interest-calculator";

const s = (d: Decimal) => d.toFixed(2);
const noHolidays = makeHolidayChecker();

// ─── money.ts ────────────────────────────────────────────────────────────────
describe("money", () => {
  it("rejects native floats but accepts safe integers and strings", () => {
    expect(() => money(0.1)).toThrow(/FLOAT_MONEY_REJECTED/);
    expect(money(5).toString()).toBe("5");
    expect(money("0.1").plus("0.2").eq("0.3")).toBe(true);
  });

  it("rounds ROUND_HALF_UP to Poisha", () => {
    expect(s(round2("2.345"))).toBe("2.35");
    expect(s(round2("2.344"))).toBe("2.34");
    expect(s(round2("-2.345"))).toBe("-2.35");
  });

  it("converts Poisha exactly and refuses sub-Poisha precision", () => {
    expect(toPoisha("12.34")).toBe(BigInt(1234));
    expect(() => toPoisha("1.005")).toThrow(/SUB_POISHA/);
    expect(s(fromPoisha(BigInt(1234)))).toBe("12.34");
  });

  it("sums without drift and emits DB strings", () => {
    expect(s(sum(Array.from({ length: 10 }, () => "0.1")))).toBe("1.00");
    expect(toDbMoney("5")).toBe("5.00");
  });
});

// ─── formatters.ts ───────────────────────────────────────────────────────────
describe("formatters", () => {
  it("normalizes Bengali digits", () => {
    expect(normalizeBengaliDigits("১২৩৪৫.৬৭")).toBe("12345.67");
    expect(normalizeBengaliDigits("০১৭৩১-402777")).toBe("01731-402777");
  });

  it("formats Lakh/Crore grouping in EN and BN", () => {
    expect(formatBdt("1250000")).toBe("৳ 12,50,000.00");
    expect(formatBdt("1250000", "bn")).toBe("৳ ১২,৫০,০০০.০০");
    expect(formatBdt("123456789.5")).toBe("৳ 12,34,56,789.50");
    expect(formatBdt("999")).toBe("৳ 999.00");
    expect(formatBdt("1000")).toBe("৳ 1,000.00");
    expect(formatBdt("0")).toBe("৳ 0.00");
    expect(formatBdt("-1500.5")).toBe("-৳ 1,500.50");
    expect(formatBdt("1500", "en", { symbol: false })).toBe("1,500.00");
  });

  it("parses typed amounts including Bengali digits", () => {
    expect(s(parseAmountInput("৳ ১২,৫০০.৫০"))).toBe("12500.50");
    expect(() => parseAmountInput("12a")).toThrow(/INVALID_AMOUNT/);
  });

  it("formats dates strictly as DD-MM-YYYY in Asia/Dhaka", () => {
    expect(formatDateBd(new Date("2026-11-11T00:00:00Z"))).toBe("11-11-2026");
    expect(formatDateBd(new Date("2026-11-11T00:00:00Z"), "bn")).toBe("১১-১১-২০২৬");
    expect(formatDateBd(new Date("2026-11-11T20:00:00Z"))).toBe("12-11-2026"); // 02:00 next day in Dhaka
  });

  it("parses DD-MM-YYYY and rejects impossible dates", () => {
    expect(parseDateBd("১১-১১-২০২৬").toISOString()).toBe("2026-11-11T00:00:00.000Z");
    expect(() => parseDateBd("29-02-2025")).toThrow(/INVALID_CALENDAR_DATE/);
    expect(() => parseDateBd("2026-11-11")).toThrow(/INVALID_DATE_FORMAT/);
  });
});

// ─── number-to-words.ts ──────────────────────────────────────────────────────
describe("amount in words", () => {
  it("matches the spec example 3240.00", () => {
    expect(amountInWordsEn("3240.00")).toBe("Three Thousand Two Hundred Forty Taka Only");
    expect(amountInWordsBn("3240.00")).toBe("তিন হাজার দুইশত চল্লিশ টাকা মাত্র");
  });

  it("uses Lakh and Crore", () => {
    expect(amountInWordsEn("1250000")).toBe("Twelve Lakh Fifty Thousand Taka Only");
    expect(amountInWordsBn("1250000")).toBe("বারো লক্ষ পঞ্চাশ হাজার টাকা মাত্র");
    expect(amountInWordsEn("10000000")).toBe("One Crore Taka Only");
    expect(amountInWordsBn("10000000")).toBe("এক কোটি টাকা মাত্র");
    expect(amountInWordsEn("1234567890")).toBe(
      "One Hundred Twenty Three Crore Forty Five Lakh Sixty Seven Thousand Eight Hundred Ninety Taka Only",
    );
  });

  it("handles Poisha and zero", () => {
    expect(amountInWordsEn("105.50")).toBe("One Hundred Five Taka and Fifty Poisha Only");
    expect(amountInWordsBn("105.50")).toBe("একশত পাঁচ টাকা পঞ্চাশ পয়সা মাত্র");
    expect(amountInWordsEn("0")).toBe("Zero Taka Only");
    expect(amountInWordsBn("0")).toBe("শূন্য টাকা মাত্র");
  });

  it("has a complete 0–99 Bengali table and rejects negatives", () => {
    expect(__BN_0_99_LENGTH).toBe(100);
    expect(amountInWordsBn("99")).toBe("নিরানব্বই টাকা মাত্র");
    expect(amountInWordsBn("25")).toBe("পঁচিশ টাকা মাত্র");
    expect(() => amountInWordsEn("-1")).toThrow(/NEGATIVE/);
  });
});

// ─── General Savings (§6.1) ─────────────────────────────────────────────────
describe("general savings 5th-to-last-day minimum balance", () => {
  it("counts deposits on days 1–5 but not later deposits", () => {
    const early = scanSavingsMonth({
      year: 2026, month: 1, openingBalance: "1000",
      snapshots: [{ date: "2026-01-05", closingBalance: "2000" }],
    });
    expect(s(early.minimumBalance)).toBe("2000.00");

    const late = scanSavingsMonth({
      year: 2026, month: 1, openingBalance: "1000",
      snapshots: [{ date: "2026-01-06", closingBalance: "2000" }],
    });
    expect(s(late.minimumBalance)).toBe("1000.00");
    expect(s(late.closingBalance)).toBe("2000.00");
  });

  it("drops to the lowest trough after a withdrawal in the window", () => {
    const m = scanSavingsMonth({
      year: 2026, month: 3, openingBalance: "3200",
      snapshots: [
        { date: "2026-03-05", closingBalance: "200" },
        { date: "2026-03-25", closingBalance: "5000" },
      ],
    });
    expect(s(m.minimumBalance)).toBe("200.00");
  });

  it("computes JAN_JUN half-year interest across carried-forward months", () => {
    const r = halfYearSavingsInterest({
      year: 2026, period: "JAN_JUN", openingBalance: "1000", annualRatePercent: "6.00",
      snapshots: [
        { date: "2026-01-03", closingBalance: "1500" },
        { date: "2026-01-10", closingBalance: "2500" },
        { date: "2026-01-20", closingBalance: "2200" },
        { date: "2026-02-06", closingBalance: "3200" },
        { date: "2026-03-05", closingBalance: "200" },
        { date: "2026-03-25", closingBalance: "5000" },
      ],
    });
    // M = 1500, 2200, 200, 5000, 5000, 5000 → Σ 18900 × 0.06/12 = 94.50
    expect(r.qualifyingMonths).toEqual({
      "1": "1500.00", "2": "2200.00", "3": "200.00", "4": "5000.00", "5": "5000.00", "6": "5000.00",
    });
    expect(s(r.interestAmount)).toBe("94.50");
  });

  it("rounds once on the half-year total, not per month", () => {
    // 101 × 0.005 = 0.505/month; per-month rounding would give 3.06, correct total is 3.03
    const r = halfYearSavingsInterest({
      year: 2026, period: "JUL_DEC", openingBalance: "101", annualRatePercent: "6", snapshots: [],
    });
    expect(s(r.interestAmount)).toBe("3.03");
    expect(r.months.map((m) => m.month)).toEqual([7, 8, 9, 10, 11, 12]);
  });

  it("enforces lien, fine and the 20 BDT floor on withdrawals", () => {
    expect(s(savingsMaxWithdrawable({ currentBalance: "5000", lienLockedAmount: "1000", unpaidDepositFine: "50" }))).toBe("3930.00");
    expect(s(savingsMaxWithdrawable({ currentBalance: "5000", lienLockedAmount: "1000", unpaidDepositFine: "50", closingAccount: true }))).toBe("3950.00");
    expect(s(savingsMaxWithdrawable({ currentBalance: "15", lienLockedAmount: "0", unpaidDepositFine: "0" }))).toBe("0.00");
  });
});

// ─── MSS / CESS (§6.2, §6.3) ────────────────────────────────────────────────
describe("term schemes", () => {
  it("computes annuity-due compound maturity (reference values from Python decimal)", () => {
    expect(s(termMaturityCompound({ monthlyInstallment: "1000", annualRatePercent: "6", totalInstallments: 60 }))).toBe("70118.88");
    expect(s(termMaturityCompound({ monthlyInstallment: "500", annualRatePercent: "6", totalInstallments: 120, bonus: "2000" }))).toBe("84349.37");
    expect(s(termMaturityCompound({ monthlyInstallment: "500", annualRatePercent: "0", totalInstallments: 60 }))).toBe("30000.00");
  });

  it("supports bylaw slab lookup mode", () => {
    const r = termMaturity({
      calculationMode: "BYLAW_SLAB_LOOKUP", monthlyInstallment: "500", totalInstallments: 60,
      annualRatePercent: "6", guaranteedMaturityAmt: "36000",
    });
    expect(s(r.totalPrincipal)).toBe("30000.00");
    expect(s(r.interestPlusBonus)).toBe("6000.00");
    expect(() =>
      termMaturity({ calculationMode: "BYLAW_SLAB_LOOKUP", monthlyInstallment: "500", totalInstallments: 60, annualRatePercent: "6", guaranteedMaturityAmt: "29999" }),
    ).toThrow(/BELOW_PRINCIPAL/);
  });

  it("applies premature encashment rules", () => {
    const base = { monthlyInstallment: "500", totalInstallments: 60, unpaidLateFine: "20", generalSavingsRatePercent: "6" };
    const under12 = termPrematureEncashment({ ...base, paidInstallments: 11, principalDeposited: "5500" });
    expect(under12.rule).toBe("NO_INTEREST_UNDER_12");
    expect(s(under12.payout)).toBe("5480.00");

    // I = 500 × 0.005 × (24×25/2 = 300) = 750
    const at24 = termPrematureEncashment({ ...base, paidInstallments: 24, principalDeposited: "12000" });
    expect(s(at24.interest)).toBe("750.00");
    expect(s(at24.payout)).toBe("12730.00");

    expect(() => termPrematureEncashment({ ...base, paidInstallments: 60, principalDeposited: "30000" })).toThrow(/MATURED/);
  });

  it("validates tenures per scheme", () => {
    expect(() => assertValidTermTenure("MONTHLY_SAVINGS_SCHEME", 60)).not.toThrow();
    expect(() => assertValidTermTenure("CHILD_EDUCATION_SAVINGS", 252)).not.toThrow();
    expect(() => assertValidTermTenure("CHILD_EDUCATION_SAVINGS", 60)).toThrow(/INVALID_TERM_TENURE/);
  });

  it("enforces CESS child age 1 day to 12 years", () => {
    expect(validateCessChildAge("2026-01-01", "2026-01-01").ok).toBe(false);
    expect(validateCessChildAge("2026-01-01", "2026-01-02")).toEqual({ ok: true, ageDays: 1 });
    expect(validateCessChildAge("2014-11-12", "2026-11-12").ok).toBe(true); // exactly 12th birthday
    const over = validateCessChildAge("2014-11-12", "2026-11-13");
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.bn).toBe("ভর্তির সময় শিশুর বয়স ১ দিন থেকে ১২ বছরের মধ্যে হতে হবে।");
    expect(validateCessChildAge("2016-02-29", "2028-02-29").ok).toBe(true); // leap-day DOB
    expect(validateCessChildAge("2016-02-29", "2028-03-01").ok).toBe(false);
  });

  it("generates monthly term installments due on the 10th", () => {
    const rows = generateTermInstallmentSchedule({ startDate: "2026-11-12", totalInstallments: 60, monthlyInstallment: "500" });
    expect(rows).toHaveLength(60);
    expect(rows[0]).toMatchObject({ installmentNo: 1, billingYear: 2026, billingMonth: 11 });
    expect(rows[0]!.dueDate.toISOString().slice(0, 10)).toBe("2026-11-10");
    expect(rows[59]).toMatchObject({ billingYear: 2031, billingMonth: 10 });
  });
});

// ─── FDR (§6.4) ─────────────────────────────────────────────────────────────
describe("FDR", () => {
  it("computes at-maturity simple and annual-compound amounts", () => {
    expect(s(fdrInterest({ principal: "100000", annualRatePercent: "9", tenureMonths: 12, payoutMode: "AT_MATURITY" }).maturityAmount)).toBe("109000.00");
    expect(s(fdrInterest({ principal: "100000", annualRatePercent: "9", tenureMonths: 36, payoutMode: "AT_MATURITY" }).maturityAmount)).toBe("127000.00");
    expect(s(fdrInterest({ principal: "100000", annualRatePercent: "10", tenureMonths: 24, payoutMode: "AT_MATURITY", compounding: "ANNUAL" }).maturityAmount)).toBe("121000.00");
  });

  it("computes periodic payouts", () => {
    const m = fdrInterest({ principal: "100000", annualRatePercent: "9", tenureMonths: 12, payoutMode: "MONTHLY" });
    expect([s(m.periodicPayout!), m.payoutCount, s(m.totalInterest), s(m.maturityAmount)]).toEqual(["750.00", 12, "9000.00", "100000.00"]);
    const q = fdrInterest({ principal: "100000", annualRatePercent: "9", tenureMonths: 24, payoutMode: "QUARTERLY" });
    expect([s(q.periodicPayout!), q.payoutCount]).toEqual(["2250.00", 8]);
    const y = fdrInterest({ principal: "100000", annualRatePercent: "9", tenureMonths: 60, payoutMode: "YEARLY" });
    expect([s(y.periodicPayout!), y.payoutCount]).toEqual(["9000.00", 5]);
  });

  it("rejects unsupported tenures", () => {
    expect(() => fdrInterest({ principal: "1000", annualRatePercent: "9", tenureMonths: 18, payoutMode: "MONTHLY" })).toThrow(/INVALID_FDR_TENURE/);
  });
});

// ─── Holidays & due dates (§8.1) ────────────────────────────────────────────
describe("holiday-aware due dates", () => {
  it("shifts a Friday 10th to the next working day, then past gazetted holidays", () => {
    // 10-04-2026 is a Friday
    expect(effectiveGraceEndDate(2026, 4, noHolidays).toISOString().slice(0, 10)).toBe("2026-04-11");
    expect(effectiveGraceEndDate(2026, 4, makeHolidayChecker(["2026-04-11"])).toISOString().slice(0, 10)).toBe("2026-04-12");
    expect(effectiveGraceEndDate(2026, 3, noHolidays).toISOString().slice(0, 10)).toBe("2026-03-10");
  });

  it("generates monthly loan due dates on the 10th with nominal billing month", () => {
    const d = generateDueDates({ disbursementDate: "2026-03-15", count: 2, frequency: "MONTHLY", isHoliday: noHolidays });
    expect(d[0]).toMatchObject({ billingYear: 2026, billingMonth: 4 });
    expect(d[0]!.dueDate.toISOString().slice(0, 10)).toBe("2026-04-11");
    expect(d[1]!.dueDate.toISOString().slice(0, 10)).toBe("2026-05-10");
  });

  it("skips Fridays for daily and shifts weekly dates", () => {
    const daily = generateDueDates({ disbursementDate: "2026-11-12", count: 2, frequency: "DAILY", isHoliday: noHolidays });
    expect(daily.map((r) => r.dueDate.toISOString().slice(0, 10))).toEqual(["2026-11-14", "2026-11-15"]);
    const weekly = generateDueDates({ disbursementDate: "2026-11-06", count: 1, frequency: "WEEKLY", isHoliday: noHolidays });
    expect(weekly[0]!.dueDate.toISOString().slice(0, 10)).toBe("2026-11-14");
  });
});

// ─── Loans (§7.3) ───────────────────────────────────────────────────────────
describe("loan schedules", () => {
  const disb = utcDate(2026, 11, 12);

  it("builds a reducing-balance EMI schedule with zero principal drift", () => {
    const r = generateLoanSchedule({ principal: "100000", annualRatePercent: "12", installments: 12, method: "REDUCING_BALANCE", disbursementDate: disb, isHoliday: noHolidays });
    expect(s(r.installmentAmount)).toBe("8884.88");
    expect(r.rows[0]).toMatchObject({ installmentNo: 1 });
    expect(s(r.rows[0]!.interestDue)).toBe("1000.00");
    expect(s(r.rows[0]!.principalDue)).toBe("7884.88");
    expect(s(r.rows[0]!.closingBalance)).toBe("92115.12");
    expect(s(sum(r.rows.map((x) => x.principalDue)))).toBe("100000.00");
    expect(s(r.rows[11]!.closingBalance)).toBe("0.00");
    expect(r.totalInterest.minus("6618.56").abs().lte("0.05")).toBe(true);
  });

  it("builds a flat-rate schedule with final-installment adjustment", () => {
    const r = generateLoanSchedule({ principal: "10000", annualRatePercent: "12", installments: 12, method: "FLAT_RATE", disbursementDate: disb, isHoliday: noHolidays });
    expect(s(r.totalInterest)).toBe("1200.00");
    expect(s(r.rows[0]!.principalDue)).toBe("833.33");
    expect(s(r.rows[11]!.principalDue)).toBe("833.37");
    expect(s(r.totalPayable)).toBe("11200.00");

    const odd = generateLoanSchedule({ principal: "1000", annualRatePercent: "10", installments: 7, method: "FLAT_RATE", disbursementDate: disb, isHoliday: noHolidays });
    expect(s(odd.totalInterest)).toBe("58.33");
    expect(s(odd.rows[6]!.interestDue)).toBe("8.35");
    expect(s(odd.rows[6]!.principalDue)).toBe("142.84");
  });

  it("supports whole-Taka principal rounding", () => {
    const r = generateLoanSchedule({ principal: "10000", annualRatePercent: "12", installments: 12, method: "FLAT_RATE", disbursementDate: disb, isHoliday: noHolidays, roundingUnit: "TAKA" });
    expect(s(r.rows[0]!.principalDue)).toBe("833.00");
    expect(s(r.rows[11]!.principalDue)).toBe("837.00");
  });

  it("rejects invalid inputs and impossible rounding", () => {
    expect(() => generateLoanSchedule({ principal: "0", annualRatePercent: "12", installments: 12, method: "FLAT_RATE", disbursementDate: disb, isHoliday: noHolidays })).toThrow(/POSITIVE/);
    expect(() => generateLoanSchedule({ principal: "3", annualRatePercent: "0", installments: 6, method: "FLAT_RATE", disbursementDate: disb, isHoliday: noHolidays, roundingUnit: "TAKA" })).toThrow(/NEGATIVE_PRINCIPAL/);
  });

  it("accrues monthly interest on actual outstanding", () => {
    expect(s(monthlyInterestAccrual("45678.90", "12"))).toBe("456.79");
  });

  it("quotes early settlement with and without rebate", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      installmentNo: i + 1, principalDue: "1000", interestDue: "120",
      principalPaid: i < 3 ? "1000" : "0", interestPaid: i < 3 ? "120" : "0",
    }));
    const withRebate = earlySettlementQuote({ rows, settlementInstallmentNo: 4, applyRebate: true });
    expect([s(withRebate.principalOutstanding), s(withRebate.interestPayable), s(withRebate.rebate), s(withRebate.totalPayable)])
      .toEqual(["9000.00", "120.00", "960.00", "9120.00"]);
    const noRebate = earlySettlementQuote({ rows, settlementInstallmentNo: 4, applyRebate: false });
    expect(s(noRebate.totalPayable)).toBe("10080.00");
  });
});

// ─── Fines (§8.2) ───────────────────────────────────────────────────────────
describe("late fines", () => {
  it("computes Code 09 and Code 06 fines on the overdue portion", () => {
    expect(s(termDepositLateFine({ amountDue: "500", amountPaid: "200", lateFeePerHundred: "2" }))).toBe("6.00");
    expect(s(termDepositLateFine({ amountDue: "500", amountPaid: "500", lateFeePerHundred: "2" }))).toBe("0.00");
    expect(s(loanLateFine({ totalDue: "1120", principalPaid: "1000", interestPaid: "0", fineRatePercent: "2" }))).toBe("2.40");
  });
});

// ─── Lease / Ijara (§7.5) ───────────────────────────────────────────────────
describe("lease schedules", () => {
  const disb = utcDate(2026, 11, 12);

  it("splits even rentals into principal and profit", () => {
    const r = generateLeaseSchedule({ assetCost: "150000", downPayment: "30000", totalMarkupProfit: "21600", totalRentals: 24, buyoutResidualAmount: "500", disbursementDate: disb, isHoliday: noHolidays });
    expect([s(r.netFinancedAmount), s(r.totalLeaseValue), s(r.rentalAmount), s(r.buyoutResidualAmount)]).toEqual(["120000.00", "141600.00", "5900.00", "500.00"]);
    expect([s(r.rows[0]!.expectedPrincipal), s(r.rows[0]!.expectedProfit)]).toEqual(["5000.00", "900.00"]);
  });

  it("absorbs rounding in the final rental with exact totals", () => {
    const r = generateLeaseSchedule({ assetCost: "100000", downPayment: "0", totalMarkupProfit: "10000", totalRentals: 7, disbursementDate: disb, isHoliday: noHolidays });
    expect(s(r.rentalAmount)).toBe("15714.29");
    expect(s(r.rows[6]!.expectedTotal)).toBe("15714.26");
    expect(s(r.rows[6]!.expectedPrincipal)).toBe("14285.74");
    expect(s(sum(r.rows.map((x) => x.expectedTotal)))).toBe("110000.00");
    expect(s(sum(r.rows.map((x) => x.expectedProfit)))).toBe("10000.00");
  });

  it("rejects a down payment at or above cost", () => {
    expect(() => generateLeaseSchedule({ assetCost: "1000", downPayment: "1000", totalMarkupProfit: "0", totalRentals: 3, disbursementDate: disb, isHoliday: noHolidays })).toThrow(/DOWN_PAYMENT/);
  });
});
