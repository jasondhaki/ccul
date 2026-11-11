import Decimal from "decimal.js";

// Global commercial-rounding config for every BDT/Poisha calculation in the app.
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };

/** Anything we accept as money: Decimal, a numeric string, a Prisma.Decimal, or a safe integer. */
export type MoneyInput = Decimal | string | number | { toString(): string };

/**
 * Converts input into a Decimal. Non-integer JS numbers are rejected outright:
 * a float has already lost precision before it reaches us (zero-float guardrail).
 */
export function money(value: MoneyInput): Decimal {
  if (value instanceof Decimal) return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError(`FLOAT_MONEY_REJECTED: ${value} — pass amounts as strings or Decimal`);
    }
    return new Decimal(value);
  }
  const str = typeof value === "string" ? value.trim() : value.toString();
  if (str === "") throw new TypeError("INVALID_MONEY: empty value");
  return new Decimal(str);
}

/** Round to 2 dp (Poisha) using ROUND_HALF_UP — only at posting / schedule-row boundaries. */
export function round2(value: MoneyInput): Decimal {
  return money(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Round to whole Taka (ROUND_HALF_UP). */
export function roundTaka(value: MoneyInput): Decimal {
  return money(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

export function sum(values: readonly MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(money(v)), new Decimal(0));
}

export function maxMoney(...values: MoneyInput[]): Decimal {
  return Decimal.max(...values.map(money));
}

export function minMoney(...values: MoneyInput[]): Decimal {
  return Decimal.min(...values.map(money));
}

/** 1 BDT = 100 Poisha. Throws if the amount carries sub-Poisha precision. */
export function toPoisha(value: MoneyInput): bigint {
  const p = money(value).mul(100);
  if (!p.isInteger()) throw new RangeError(`SUB_POISHA_PRECISION: ${money(value).toString()}`);
  return BigInt(p.toFixed(0));
}

export function fromPoisha(poisha: bigint): Decimal {
  return new Decimal(poisha.toString()).div(100);
}

/** Canonical 2-dp string for Prisma `@db.Decimal(15, 2)` writes. */
export function toDbMoney(value: MoneyInput): string {
  return round2(value).toFixed(2);
}

/** Percentage (e.g. "12.00") to a decimal fraction (0.12). */
export function percentToRate(percent: MoneyInput): Decimal {
  return money(percent).div(100);
}

export const ZERO = new Decimal(0);
