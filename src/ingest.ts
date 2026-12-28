// Reads one CSV side (bank or ledger) into typed rows. Columns are found by the header names in
// the column map; a row that cannot be typed is returned as rejected with its line, never dropped.
import { parseCsv } from "./csv.ts";
import { parseAmount } from "./money.ts";
import { parseDate, DATE_FORMATS, type DateFormat } from "./dates.ts";
import type { Rejected, Row, Side } from "./types.ts";

export interface SideConfig {
  columns: {
    id?: string;
    date: string;
    description?: string;
    amount?: string; // one signed column, or
    debit?: string; // money out (written as a positive figure)
    credit?: string; // money in
    currency?: string;
    counterparty?: string;
    reference?: string;
  };
  date_format: DateFormat;
  currency?: string; // used when there is no currency column
  decimal?: "." | ",";
  flip_sign?: boolean; // for a ledger that records money in as negative
}

export interface IngestResult {
  rows: Row[];
  rejected: Rejected[];
  header_problems: string[];
}

export function ingest(text: string, file: string, side: Side, cfg: SideConfig): IngestResult {
  const records = parseCsv(text);
  const rows: Row[] = [];
  const rejected: Rejected[] = [];
  const header_problems: string[] = [];
  if (!DATE_FORMATS.includes(cfg.date_format)) header_problems.push(`date_format "${cfg.date_format}" is not one of ${DATE_FORMATS.join(", ")}`);
  if (records.length === 0) return { rows, rejected, header_problems: [...header_problems, "file is empty"] };
  if (records[0].problem) header_problems.push(`header has ${records[0].problem.replace("_", " ")} on line ${records[0].line}`);
  const header = records[0].cells.map((h) => h.trim());
  const col = (name?: string): number => (name === undefined ? -1 : header.indexOf(name));
  const c = cfg.columns;
  const need: [string, string | undefined][] = [["date", c.date]];
  if (c.amount === undefined) need.push(["debit", c.debit], ["credit", c.credit]);
  else need.push(["amount", c.amount]);
  for (const [field, name] of need) if (col(name) < 0) header_problems.push(`column for ${field} ("${name ?? "not set"}") is not in the header`);
  for (const [field, name] of Object.entries(c)) if (name !== undefined && col(name) < 0 && !header_problems.some((p) => p.includes(`"${name}"`))) header_problems.push(`column for ${field} ("${name}") is not in the header`);
  if (c.currency === undefined && cfg.currency === undefined) header_problems.push("no currency column and no currency set");
  if (header_problems.length > 0) return { rows, rejected, header_problems };

  const seen = new Set<string>();
  for (const rec of records.slice(1)) {
    const get = (name?: string) => (name === undefined ? "" : (rec.cells[col(name)] ?? "").trim());
    const reject = (field: string, problem: string, raw: string) => rejected.push({ side, file, line: rec.line, field, problem, raw });
    if (rec.problem) { reject("csv", rec.problem, rec.cells.join(",")); continue; }
    const currency = (c.currency !== undefined ? get(c.currency) : cfg.currency!).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) { reject("currency", "not_an_iso_code", currency); continue; }
    const date = parseDate(get(c.date), cfg.date_format);
    if (!date.ok) { reject("date", date.problem, get(c.date)); continue; }
    let minor: number;
    if (c.amount !== undefined) {
      const a = parseAmount(get(c.amount), currency, cfg.decimal);
      if (!a.ok) { reject("amount", a.problem, get(c.amount)); continue; }
      minor = a.minor;
    } else {
      const dRaw = get(c.debit); const cRaw = get(c.credit);
      if ((dRaw === "") === (cRaw === "")) { reject("amount", dRaw === "" ? "debit_and_credit_both_empty" : "debit_and_credit_both_filled", `${dRaw}|${cRaw}`); continue; }
      const a = parseAmount(dRaw || cRaw, currency, cfg.decimal);
      if (!a.ok) { reject(dRaw ? "debit" : "credit", a.problem, dRaw || cRaw); continue; }
      minor = dRaw ? -Math.abs(a.minor) : Math.abs(a.minor);
    }
    if (cfg.flip_sign) minor = -minor;
    if (minor === 0) { reject("amount", "zero_amount", get(c.amount ?? c.debit)); continue; }
    let id = get(c.id);
    if (id === "") id = `${side === "bank" ? "B" : "L"}-line${rec.line}`;
    if (seen.has(id)) { reject("id", "duplicate_id", id); continue; }
    seen.add(id);
    rows.push({
      side, id, file, line: rec.line, date: date.iso, day: date.day,
      amount: { minor, currency }, description: get(c.description),
      counterparty: get(c.counterparty) || undefined, reference: get(c.reference) || undefined,
    });
  }
  return { rows, rejected, header_problems };
}
