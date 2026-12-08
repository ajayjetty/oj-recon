// Scores a result against an answer key. Typed fields only: sets of row ids, kinds, minor units.
import type { ReconResult } from "../src/engine.ts";

export interface Key {
  groups: { kind: string; bank: string[]; ledger: string[]; difference_minor: number }[];
  open: { kind: "in_bank_not_ledger" | "in_ledger_not_bank"; id: string }[];
  review: string[];
  rejected: { file: string; line: number }[];
}

export interface Score {
  groups_in_key: number;
  matches_made: number;
  groups_found: number;
  wrong_matches: number;
  group_precision: number;
  group_recall: number;
  open_rows_in_key: number;
  open_rows_listed: number;
  open_row_recall: number;
  difference_groups: number;
  difference_correct: number;
  difference_accuracy: number;
  undecidable_rows: number;
  undecidable_rows_in_review: number;
  matches_on_undecidable_rows: number;
  kind_agreement: number;
  rejected_rows_listed: number;
  rejected_rows_in_key: number;
  rows_in_review: number;
  cross_currency_matches: number;
  money_check_holds: boolean;
  wrong: { match_id: string; bank: string[]; ledger: string[]; kind: string; decided_by: string }[];
  missed: { kind: string; bank: string[]; ledger: string[] }[];
}

const sig = (bank: string[], ledger: string[]) => `${[...bank].sort().join("+")}|${[...ledger].sort().join("+")}`;
const ratio = (a: number, b: number) => (b === 0 ? 1 : a / b);

export function score(r: ReconResult, key: Key, currencies: Map<string, string>): Score {
  const keyBy = new Map(key.groups.map((g) => [sig(g.bank, g.ledger), g]));
  const made = r.matches.map((m) => ({ m, s: sig(m.bank_rows.map((x) => x.id), m.ledger_rows.map((x) => x.id)) }));
  const found = made.filter((x) => keyBy.has(x.s));
  const wrong = made.filter((x) => !keyBy.has(x.s));
  const foundSigs = new Set(found.map((x) => x.s));
  const diffs = found.filter((x) => keyBy.get(x.s)!.kind === "amount_difference");
  const listedOpen = new Set(r.mismatches.filter((m) => m.kind === "in_bank_not_ledger" || m.kind === "in_ledger_not_bank").map((m) => `${m.kind}:${m.rows[0].id}`));
  const inReview = new Set(r.mismatches.filter((m) => m.kind === "needs_review").flatMap((m) => m.rows.map((x) => `${x.side}:${x.id}`)));
  const sideOf = (id: string) => (id.startsWith("L") ? "ledger" : "bank");
  const undecidableMatched = made.filter((x) => [...x.m.bank_rows, ...x.m.ledger_rows].some((row) => key.review.includes(row.id))).length;
  const rejectedListed = r.mismatches.filter((m) => m.kind === "rejected_row" && key.rejected.some((k) => k.file === m.rows[0].file && k.line === m.rows[0].line)).length;
  const cross = r.matches.filter((m) => new Set([...m.bank_rows.map((x) => currencies.get(`bank:${x.id}`)), ...m.ledger_rows.map((x) => currencies.get(`ledger:${x.id}`))]).size > 1).length;
  return {
    groups_in_key: key.groups.length,
    matches_made: made.length,
    groups_found: found.length,
    wrong_matches: wrong.length,
    group_precision: ratio(found.length, made.length),
    group_recall: ratio(found.length, key.groups.length),
    open_rows_in_key: key.open.length,
    open_rows_listed: key.open.filter((o) => listedOpen.has(`${o.kind}:${o.id}`)).length,
    open_row_recall: ratio(key.open.filter((o) => listedOpen.has(`${o.kind}:${o.id}`)).length, key.open.length),
    difference_groups: diffs.length,
    difference_correct: diffs.filter((x) => x.m.difference.minor === keyBy.get(x.s)!.difference_minor).length,
    difference_accuracy: ratio(diffs.filter((x) => x.m.difference.minor === keyBy.get(x.s)!.difference_minor).length, diffs.length),
    undecidable_rows: key.review.length,
    undecidable_rows_in_review: key.review.filter((id) => inReview.has(`${sideOf(id)}:${id}`)).length,
    matches_on_undecidable_rows: undecidableMatched,
    kind_agreement: ratio(found.filter((x) => x.m.kind === keyBy.get(x.s)!.kind).length, found.length),
    rejected_rows_listed: rejectedListed,
    rejected_rows_in_key: key.rejected.length,
    rows_in_review: inReview.size,
    cross_currency_matches: cross,
    money_check_holds: r.totals.holds,
    wrong: wrong.map((x) => ({ match_id: x.m.match_id, bank: x.m.bank_rows.map((y) => y.id), ledger: x.m.ledger_rows.map((y) => y.id), kind: x.m.kind, decided_by: x.m.decided_by })),
    missed: key.groups.filter((g) => !foundSigs.has(sig(g.bank, g.ledger))).map((g) => ({ kind: g.kind, bank: g.bank, ledger: g.ledger })),
  };
}
