import { describe, expect, it } from "vitest";
import en from "../../../locales/en.json";
import bn from "../../../locales/bn.json";
import { CHART_OF_ACCOUNTS, getGlAccount, glBalanceDelta } from "@/lib/chart-of-accounts";
import { RECEIPT_CODES, RECEIPT_CODE_LIST, paymentModeGl, resolveReceiptLine } from "@/lib/receipt-codes";
import { bangladeshHolidays, easterSunday } from "@/lib/holiday-calendar";

describe("chart of accounts", () => {
  it("has unique codes spanning 1010–5090", () => {
    const codes = CHART_OF_ACCOUNTS.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes[0]).toBe("1010");
    expect(codes.at(-1)).toBe("5090");
  });

  it("keeps balances in normal-balance sign", () => {
    expect(glBalanceDelta("ASSET", "100", "0").toFixed(2)).toBe("100.00");
    expect(glBalanceDelta("LIABILITY", "0", "100").toFixed(2)).toBe("100.00");
    expect(glBalanceDelta("REVENUE", "30", "0").toFixed(2)).toBe("-30.00");
    expect(() => getGlAccount("9999")).toThrow(/UNKNOWN_GL_ACCOUNT/);
  });
});

describe("15-code receipt map", () => {
  it("maps every code and sub-type to a real GL head with EN/BN labels", () => {
    expect(Object.keys(RECEIPT_CODES).sort()).toEqual([...RECEIPT_CODE_LIST]);
    for (const code of RECEIPT_CODE_LIST) {
      for (const sub of RECEIPT_CODES[code]) {
        expect(() => getGlAccount(sub.glAccountCode), `${code}/${sub.key}`).not.toThrow();
        expect((en.receipt.subTypes as Record<string, string>)[sub.key], sub.key).toBeTruthy();
        expect((bn.receipt.subTypes as Record<string, string>)[sub.key], sub.key).toBeTruthy();
      }
    }
  });

  it("disambiguates compound rows by subTypeKey", () => {
    expect(resolveReceiptLine("11", "FDR_DEPOSIT").glAccountCode).toBe("2040");
    expect(resolveReceiptLine("11", "PASSBOOK_FEE").glAccountCode).toBe("4060");
    expect(resolveReceiptLine("13", "DEV_FUND").glAccountCode).toBe("2060");
    expect(resolveReceiptLine("14", "FDR_LOAN_INTEREST").glAccountCode).toBe("4015");
    expect(resolveReceiptLine("08", "MSS_DEPOSIT").glAccountCode).toBe("2030"); // DPS
    expect(resolveReceiptLine("08", "CESS_DEPOSIT").glAccountCode).toBe("2035"); // CESS has its own head
    expect(resolveReceiptLine("07").key).toBe("GENERAL_SAVINGS_DEPOSIT");
    expect(() => resolveReceiptLine("07", "FDR_DEPOSIT")).toThrow(/INVALID_SUBTYPE/);
    expect(() => resolveReceiptLine("16")).toThrow(/INVALID_RECEIPT_CODE/);
  });

  it("routes payment modes to cash, bank or MFS", () => {
    expect([paymentModeGl("CASH"), paymentModeGl("CHEQUE"), paymentModeGl("MFS_BKASH")]).toEqual(["1010", "1020", "1030"]);
  });
});

describe("holiday calendar", () => {
  it("computes Easter Sunday", () => {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    expect(iso(easterSunday(2025))).toBe("2025-04-20");
    expect(iso(easterSunday(2026))).toBe("2026-04-05");
    expect(iso(easterSunday(2027))).toBe("2027-03-28");
  });

  it("includes Christmas, Victory Day and Good Friday", () => {
    const titles = bangladeshHolidays(2026).map((h) => `${h.date.toISOString().slice(0, 10)} ${h.titleEn}`);
    expect(titles).toContain("2026-12-25 Christmas Day");
    expect(titles).toContain("2026-12-16 Victory Day");
    expect(titles).toContain("2026-04-03 Good Friday");
  });
});
