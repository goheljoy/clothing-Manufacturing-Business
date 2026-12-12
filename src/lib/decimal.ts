import Decimal from "decimal.js";

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DecimalInput = Decimal | string | number | { toString(): string } | null | undefined;

export function d(value: DecimalInput): Decimal {
  if (value === null || value === undefined || value === "") {
    return new Decimal(0);
  }
  return new Decimal(value.toString());
}

export function round2(value: DecimalInput): Decimal {
  return d(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function round3(value: DecimalInput): Decimal {
  return d(value).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function toMoneyNumber(value: DecimalInput): number {
  return round2(value).toNumber();
}

export function toMoneyString(value: DecimalInput): string {
  return round2(value).toFixed(2);
}

export function add(...values: DecimalInput[]): Decimal {
  return values.reduce<Decimal>((acc, val) => acc.plus(d(val)), new Decimal(0));
}

export function sub(a: DecimalInput, b: DecimalInput): Decimal {
  return d(a).minus(d(b));
}

export function mul(a: DecimalInput, b: DecimalInput): Decimal {
  return d(a).times(d(b));
}

export function div(a: DecimalInput, b: DecimalInput): Decimal {
  const divisor = d(b);
  if (divisor.isZero()) return new Decimal(0);
  return d(a).dividedBy(divisor);
}

export function sumBy<T>(items: T[], selector: (item: T) => DecimalInput): Decimal {
  return items.reduce<Decimal>((acc, item) => acc.plus(d(selector(item))), new Decimal(0));
}

export function isBalanced(debits: DecimalInput[], credits: DecimalInput[]): boolean {
  const totalDebit = round2(add(...debits));
  const totalCredit = round2(add(...credits));
  return totalDebit.equals(totalCredit) && totalDebit.greaterThan(0);
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrCompactFormatter = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(value: DecimalInput, withSymbol = true): string {
  const num = round2(value).toNumber();
  const safeNum = Object.is(num, -0) ? 0 : num;
  return withSymbol ? inrFormatter.format(safeNum) : inrCompactFormatter.format(safeNum);
}

export function formatQty(value: DecimalInput): string {
  const dec = round3(value);
  const num = dec.toNumber();
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(Object.is(num, -0) ? 0 : num);
}
