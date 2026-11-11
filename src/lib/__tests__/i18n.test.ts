import { describe, expect, it } from "vitest";
import en from "../../../locales/en.json";
import bn from "../../../locales/bn.json";
import { parseLocale, translate } from "@/lib/i18n";

function leafKeys(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return [prefix];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k));
}

describe("i18n dictionaries", () => {
  it("en and bn have exactly the same keys", () => {
    expect(leafKeys(bn).sort()).toEqual(leafKeys(en).sort());
  });

  it("has no empty translations", () => {
    for (const dict of [en, bn]) {
      for (const key of leafKeys(dict)) {
        const value = key.split(".").reduce<unknown>((n, p) => (n as Record<string, unknown>)[p], dict);
        expect(value, key).not.toBe("");
      }
    }
  });

  it("covers all 15 receipt codes in both languages", () => {
    const codes = Array.from({ length: 15 }, (_, i) => String(i + 1).padStart(2, "0"));
    expect(Object.keys(en.receipt.codes).sort()).toEqual(codes);
    expect(Object.keys(bn.receipt.codes).sort()).toEqual(codes);
  });

  it("uses the same {params} in both languages", () => {
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of leafKeys(en)) {
      const get = (d: unknown) => key.split(".").reduce<unknown>((n, p) => (n as Record<string, unknown>)[p], d) as string;
      expect(params(get(bn)), key).toEqual(params(get(en)));
    }
  });
});

describe("translate", () => {
  it("resolves nested keys and interpolates, with Bengali digits for numbers in bn", () => {
    expect(translate("en", "receipt.codes.07")).toBe("Savings Deposit");
    expect(translate("bn", "receipt.codes.07")).toBe("সঞ্চয় জমা");
    expect(translate("en", "dashboard.receiptCount", { count: 14 })).toBe("14 receipts");
    expect(translate("bn", "dashboard.receiptCount", { count: 14 })).toBe("১৪টি রশিদ");
  });

  it("defaults unknown locales to English", () => {
    expect(parseLocale("fr")).toBe("en");
    expect(parseLocale(undefined)).toBe("en");
    expect(parseLocale("bn")).toBe("bn");
  });
});
