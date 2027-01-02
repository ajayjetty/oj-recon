// Writes the three outputs: matches.json (typed), mismatches.csv (one line per row), report.md.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { formatMoney } from "./money.ts";
import type { ReconResult } from "./engine.ts";
import type { Mismatch } from "./types.ts";

const LABEL: Record<Mismatch["kind"], string> = {
  in_bank_not_ledger: "In the bank, not in the ledger",
  in_ledger_not_bank: "In the ledger, not in the bank",
  amount_difference: "Matched with a difference (fee, charge or short payment)",
  needs_review: "Needs a person to choose",
  rejected_row: "Row could not be read",
};

const REASON: Record<string, string> = {
  several_equal_answers: "two or more pairings are equal on amount and date",
  model_chose_none: "the descriptions did not say which pairing is right",
  model_pick_refused: "a model pick failed the check and was refused",
  too_many_options_to_list: "too many possible pairings to list",
};

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function mismatchesCsv(r: ReconResult): string {
  const head = "kind,side,file,line,id,amount_minor,currency,amount,match_id,detail";
  const lines = [head];
  for (const m of r.mismatches) {
    const detail = m.review ? REASON[m.review.reason] : m.rejected ? `${m.rejected.field}: ${m.rejected.problem} (${m.rejected.raw})` : "";
    for (const row of m.rows) {
      lines.push([m.kind, row.side, row.file, row.line, row.id, m.amount?.minor ?? "", m.amount?.currency ?? "", m.amount ? formatMoney(m.amount) : "", m.match_id ?? "", detail].map(csvCell).join(","));
    }
  }
  return lines.join("\n") + "\n";
}

export function reportMd(r: ReconResult): string {
  const out: string[] = ["# Reconciliation report", ""];
  const count = (k: Mismatch["kind"]) => r.mismatches.filter((m) => m.kind === k).length;
  out.push(`Matched: ${r.matches.length} groups (${r.matches.filter((m) => m.decided_by === "model").length} chosen with the model's reading of descriptions, every one re-checked by code).`);
  out.push(`Mismatches: ${count("in_bank_not_ledger")} in the bank only, ${count("in_ledger_not_bank")} in the ledger only, ${count("amount_difference")} with a difference, ${count("needs_review")} for review, ${count("rejected_row")} rows not read.`);
  out.push(`Totals check: ${r.totals.holds ? "holds" : "FAILS"} (every row is in exactly one place, and all = matched + open + review for each currency).`);
  if (r.model.calls) out.push(`Model: ${r.model.name}, ${r.model.calls} calls, ${r.model.input_tokens} input and ${r.model.output_tokens} output tokens, $${r.model.cost_usd.toFixed(4)}.`);
  out.push("", "Nothing was posted to any ledger.", "");
  for (const kind of ["in_bank_not_ledger", "in_ledger_not_bank", "amount_difference", "needs_review", "rejected_row"] as const) {
    const ms = r.mismatches.filter((m) => m.kind === kind);
    if (!ms.length) continue;
    out.push(`## ${LABEL[kind]} (${ms.length})`, "");
    for (const m of ms) {
      const rows = m.rows.map((x) => `${x.side} ${x.id || "row"} (${x.file} line ${x.line})`).join("; ");
      const amt = m.amount ? `${formatMoney(m.amount)}: ` : "";
      let extra = "";
      if (m.review) {
        const { options } = m.review;
        const format = (o: (typeof options)[number]) => `${o.option}) bank ${o.bank.join("+") || "none"} with ledger ${o.ledger.join("+") || "none"}`;
        const shown = options.slice(0, 10).map(format).join(", ");
        const more = options.length > 10 ? `, and ${options.length - 10} more, all in matches.json` : "";
        extra = `. ${REASON[m.review.reason]}; options: ${shown}${more}`;
      } else if (m.rejected) {
        extra = `. ${m.rejected.field}: ${m.rejected.problem}, read "${m.rejected.raw}"`;
      }
      out.push(`- ${amt}${rows}${extra}`);
    }
    out.push("");
  }
  out.push("## Totals by currency", "", "| Currency | Bank all | Bank matched | Bank open | Bank review | Ledger all | Ledger matched | Ledger open | Ledger review | Holds |", "|---|---|---|---|---|---|---|---|---|---|");
  for (const c of r.totals.by_currency) {
    const f = (minor: number) => formatMoney({ minor, currency: c.currency });
    out.push(`| ${c.currency} | ${f(c.bank_all)} | ${f(c.bank_matched)} | ${f(c.bank_open)} | ${f(c.bank_review)} | ${f(c.ledger_all)} | ${f(c.ledger_matched)} | ${f(c.ledger_open)} | ${f(c.ledger_review)} | ${c.holds ? "yes" : "no"} |`);
  }
  return out.join("\n") + "\n";
}

export function writeOutputs(dir: string, r: ReconResult): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "matches.json"), JSON.stringify(r, null, 2) + "\n");
  writeFileSync(join(dir, "mismatches.csv"), mismatchesCsv(r));
  writeFileSync(join(dir, "report.md"), reportMd(r));
}
