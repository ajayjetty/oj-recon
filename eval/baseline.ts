// The baseline from docs/EVALUATION.md: for each bank line in file order, the first open ledger
// entry with the same currency, the same amount and the same date. One to one, first found.
import { checkTotals, type ReconResult } from "../src/engine.ts";
import { DEFAULT_SETTINGS, type Match, type Mismatch, type Rejected, type Row } from "../src/types.ts";

export function baseline(bank: Row[], ledger: Row[], rejected: Rejected[]): ReconResult {
  const used = new Set<string>();
  const matches: Match[] = [];
  const takenBank = new Set<string>();
  for (const b of bank) {
    const l = ledger.find((x) => !used.has(x.id) && x.amount.currency === b.amount.currency && x.amount.minor === b.amount.minor && x.date === b.date);
    if (!l) continue;
    used.add(l.id); takenBank.add(b.id);
    matches.push({
      match_id: `M${String(matches.length + 1).padStart(4, "0")}`, kind: "exact", pass: 1,
      bank_rows: [{ side: "bank", file: b.file, line: b.line, id: b.id }], ledger_rows: [{ side: "ledger", file: l.file, line: l.line, id: l.id }],
      bank_total: b.amount, ledger_total: l.amount, difference: { minor: 0, currency: b.amount.currency }, date_gap_days: 0, decided_by: "code",
    });
  }
  const mismatches: Mismatch[] = [
    ...bank.filter((b) => !takenBank.has(b.id)).map((b): Mismatch => ({ kind: "in_bank_not_ledger", rows: [{ side: "bank", file: b.file, line: b.line, id: b.id }], amount: b.amount })),
    ...ledger.filter((l) => !used.has(l.id)).map((l): Mismatch => ({ kind: "in_ledger_not_bank", rows: [{ side: "ledger", file: l.file, line: l.line, id: l.id }], amount: l.amount })),
    ...rejected.map((x): Mismatch => ({ kind: "rejected_row", rows: [{ side: x.side, file: x.file, line: x.line, id: "" }], rejected: { field: x.field, problem: x.problem, raw: x.raw } })),
  ];
  return { matches, mismatches, totals: checkTotals(bank, ledger, matches, mismatches), settings: DEFAULT_SETTINGS, model: { name: "none", calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 } };
}
