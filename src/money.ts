// Money parsing and formatting with no floating point. A figure is read digit by digit into
// an integer count of minor units. Anything that is not a plain figure is refused, never guessed.
import type { Money } from "./types.ts";

// Minor-unit digits per ISO 4217 currency. Not listed means 2.
const DIGITS: Record<string, number> = {
  JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, UGX: 0, XAF: 0, XOF: 0,
  BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3, LYD: 3, IQD: 3,
};

export function minorDigits(currency: string): number {
  return DIGITS[currency] ?? 2;
}

export type ParseResult = { ok: true; minor: number } | { ok: false; problem: "empty" | "not_a_figure" | "too_many_decimals" | "too_large" };

// Accepts: 1234.56  -1,234.56  (1,234.56)  +12  1 234,56 (with decimal ",").
export function parseAmount(raw: string, currency: string, decimal: "." | "," = "."): ParseResult {
  let s = raw.trim();
  if (s === "") return { ok: false, problem: "empty" };
  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) { negative = true; s = s.slice(1, -1).trim(); }
  if (s.startsWith("-")) { negative = !negative; s = s.slice(1).trim(); } else if (s.startsWith("+")) s = s.slice(1).trim();
  const group = decimal === "." ? "," : ".";
  const parts = s.split(decimal);
  if (parts.length > 2) return { ok: false, problem: "not_a_figure" };
  const grouped = decimal === "." ? /^\d{1,3}(?:,\d{3})+$/ : /^\d{1,3}(?:\.\d{3})+$/;
  if (!/^\d+$/.test(parts[0]) && !grouped.test(parts[0]) && !/^\d{1,3}(?: \d{3})+$/.test(parts[0])) {
    return { ok: false, problem: "not_a_figure" };
  }
  const whole = parts[0].split(group).join("").split(" ").join("");
  const frac = parts[1] ?? "";
  if (!/^\d+$/.test(whole) || (parts.length === 2 && !/^\d+$/.test(frac))) return { ok: false, problem: "not_a_figure" };
  const digits = minorDigits(currency);
  if (frac.length > digits) return { ok: false, problem: "too_many_decimals" };
  const minor = Number(whole + frac.padEnd(digits, "0"));
  if (!Number.isSafeInteger(minor)) return { ok: false, problem: "too_large" };
  return { ok: true, minor: negative ? -minor : minor };
}

export function formatMoney(m: Money): string {
  const d = minorDigits(m.currency);
  const abs = Math.abs(m.minor).toString().padStart(d + 1, "0");
  const whole = d === 0 ? abs : abs.slice(0, -d);
  const frac = d === 0 ? "" : "." + abs.slice(-d);
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${m.minor < 0 ? "-" : ""}${grouped}${frac} ${m.currency}`;
}

export function sum(items: Money[], currency: string): Money {
  let minor = 0;
  for (const m of items) {
    if (m.currency !== currency) throw new Error(`currency mix: ${m.currency} in a ${currency} sum`);
    minor += m.minor;
  }
  if (!Number.isSafeInteger(minor)) throw new Error("sum too large");
  return { minor, currency };
}
