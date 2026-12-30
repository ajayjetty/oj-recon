// Runs the four passes over typed rows, resolves each pass's groups, asks the chooser only about
// ambiguous groups, re-checks every pick, and returns typed matches and mismatches.
import { passDifference, passGroups, passOneToOne, passReversal } from "./passes.ts";
import { resolve, rowKey, type Group } from "./resolve.ts";
import { sum } from "./money.ts";
import type { Chooser } from "./model.ts";
import type { Match, Mismatch, Proposal, Rejected, ReviewReason, Row, RowRef, Settings } from "./types.ts";
import type { Trace } from "./trace.ts";

export interface ReconResult {
  matches: Match[];
  mismatches: Mismatch[];
  totals: Totals;
  settings: Settings;
  model: { name: string; calls: number; input_tokens: number; output_tokens: number; cost_usd: number };
}

export interface Totals {
  by_currency: {
    currency: string;
    bank_all: number; bank_matched: number; bank_open: number; bank_review: number;
    ledger_all: number; ledger_matched: number; ledger_open: number; ledger_review: number;
    holds: boolean;
  }[];
  every_row_once: boolean;
  holds: boolean;
}

const ref = (r: Row): RowRef => ({ side: r.side, file: r.file, line: r.line, id: r.id });

// The pass rule each proposal must satisfy, re-checked on anything the model picks.
function satisfies(p: Proposal, s: Settings): boolean {
  const rows = [...p.bank, ...p.ledger];
  if (rows.length === 0) return false;
  const cur = rows[0].amount.currency;
  if (rows.some((r) => r.amount.currency !== cur)) return false;
  const b = p.bank.reduce((t, r) => t + r.amount.minor, 0);
  const l = p.ledger.reduce((t, r) => t + r.amount.minor, 0);
  for (const x of p.bank) for (const y of p.ledger) if (Math.abs(x.day - y.day) > s.date_window_days) return false;
  if (p.pass === 4) {
    const pair = p.bank.length ? p.bank : p.ledger;
    return pair.length === 2 && pair[0].amount.minor + pair[1].amount.minor === 0 && Math.abs(pair[0].day - pair[1].day) <= s.date_window_days;
  }
  if (Math.sign(b) !== Math.sign(l)) return false;
  if (p.pass === 3) { const d = b - l; return d < 0 && -d > s.amount_tolerance_minor && -d * 100 <= s.difference_max_pct * Math.abs(l); }
  return Math.abs(b - l) <= s.amount_tolerance_minor;
}

function toMatch(p: Proposal, n: number, decided: "code" | "model"): Match {
  const cur = [...p.bank, ...p.ledger][0].amount.currency;
  const bt = sum(p.bank.map((r) => r.amount), cur);
  const lt = sum(p.ledger.map((r) => r.amount), cur);
  // Largest day gap between the two sides; for a reversal pair, between its two rows.
  const pairs: [Row, Row][] = p.bank.length && p.ledger.length
    ? p.bank.flatMap((x) => p.ledger.map((y): [Row, Row] => [x, y]))
    : [[[...p.bank, ...p.ledger][0], [...p.bank, ...p.ledger][1]]];
  let gap = 0;
  for (const [x, y] of pairs) gap = Math.max(gap, Math.abs(x.day - y.day));
  return {
    match_id: `M${String(n).padStart(4, "0")}`,
    kind: p.kind, pass: p.pass,
    bank_rows: p.bank.map(ref), ledger_rows: p.ledger.map(ref),
    bank_total: bt, ledger_total: lt,
    difference: { minor: bt.minor - lt.minor, currency: cur },
    date_gap_days: gap,
    decided_by: decided,
  };
}

export async function reconcile(bankRows: Row[], ledgerRows: Row[], rejected: Rejected[], s: Settings, chooser: Chooser, trace: Trace): Promise<ReconResult> {
  const taken = new Set<string>(); // matched or held for review
  const open = (rows: Row[]) => rows.filter((r) => !taken.has(rowKey(r)));
  const matches: Match[] = [];
  const review: Mismatch[] = [];
  const usage = { name: chooser.name, calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 };

  const accept = (p: Proposal, decided: "code" | "model", evidence?: Match["model_evidence"]) => {
    for (const r of [...p.bank, ...p.ledger]) taken.add(rowKey(r));
    const m = toMatch(p, matches.length + 1, decided);
    if (evidence) m.model_evidence = evidence;
    matches.push(m);
  };

  const hold = (g: Group, reason: ReviewReason, options: { option: number; proposal: Proposal }[]) => {
    for (const r of g.rows) taken.add(rowKey(r));
    review.push({
      kind: "needs_review", rows: g.rows.map(ref),
      review: { reason, options: options.map((o) => ({ option: o.option, kind: o.proposal.kind, bank: o.proposal.bank.map((r) => r.id), ledger: o.proposal.ledger.map((r) => r.id) })) },
    });
  };

  const passes: [number, (b: Row[], l: Row[], s: Settings) => Proposal[]][] = [[1, passOneToOne], [2, passGroups], [3, passDifference], [4, passReversal]];
  for (const [n, pass] of passes) {
    const proposals = pass(open(bankRows), open(ledgerRows), s);
    const res = resolve(proposals);
    trace.add({ step: "pass", pass: n, open_bank: open(bankRows).length, open_ledger: open(ledgerRows).length, proposals: proposals.length, accepted_by_code: res.accepted.length, ambiguous_groups: res.ambiguous.length });
    for (const p of res.accepted) accept(p, "code");
    for (const g of res.ambiguous) {
      const options = g.proposals.map((proposal, i) => ({ option: i + 1, proposal }));
      if (g.reason === "too_many_options_to_list") { hold(g, g.reason, options); trace.add({ step: "review", pass: n, reason: g.reason, rows: g.rows.map((r) => r.id) }); continue; }

      let reply: Awaited<ReturnType<Chooser["choose"]>>;
      try {
        reply = await chooser.choose({ rows: g.rows, options });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        trace.add({
          step: "model_error",
          pass: n,
          model: chooser.name,
          rows: g.rows.map((r) => r.id),
          error: message,
        });
        hold(g, "model_error", options);
        continue;
      }

      if (reply.usage) {
        usage.calls++; usage.input_tokens += reply.usage.input_tokens; usage.output_tokens += reply.usage.output_tokens; usage.cost_usd += reply.usage.cost_usd;
      }
      // Code checks every pick: the option exists, picks do not share a row, the pass rule holds.
      const used = new Set<string>();
      const ok: { proposal: Proposal; pick: (typeof reply.picks)[number] }[] = [];
      const refused: string[] = [];
      for (const pick of reply.picks) {
        const o = options.find((x) => x.option === pick.option);
        if (!o) { refused.push(`option ${pick.option} does not exist`); continue; }
        const keys = [...o.proposal.bank, ...o.proposal.ledger].map(rowKey);
        if (keys.some((k) => used.has(k))) { refused.push(`option ${pick.option} shares a row with another pick`); continue; }
        if (!satisfies(o.proposal, s)) { refused.push(`option ${pick.option} fails the pass rule`); continue; }
        keys.forEach((k) => used.add(k));
        ok.push({ proposal: o.proposal, pick });
      }
      trace.add({
        step: "model", pass: n, model: chooser.name, rows: g.rows.map((r) => r.id), options: options.length,
        schema_ok: reply.schema_ok, schema_problem: reply.schema_problem, picks: reply.picks, none_reason: reply.none_reason,
        accepted: ok.map((x) => x.pick.option), refused, usage: reply.usage,
      });
      for (const { proposal, pick } of ok) {
        const desc = proposal.bank.map((r) => r.description).join(" | ");
        accept(proposal, "model", { bank_words: pick.bank_words, ledger_field: pick.ledger_field, words_found_in_description: pick.bank_words !== "" && desc.includes(pick.bank_words) });
      }
      const left = g.rows.filter((r) => !taken.has(rowKey(r)));
      if (left.length) {
        const reason: ReviewReason = refused.length ? "model_pick_refused" : chooser.name === "none" ? "several_equal_answers" : "model_chose_none";
        const leftKeys = new Set(left.map(rowKey));
        hold({ rows: left, proposals: [] }, reason, options.filter((o) => [...o.proposal.bank, ...o.proposal.ledger].every((r) => leftKeys.has(rowKey(r)))));
      }
    }
  }

  const mismatches: Mismatch[] = [];
  for (const m of matches) if (m.kind === "amount_difference") mismatches.push({ kind: "amount_difference", rows: [...m.bank_rows, ...m.ledger_rows], amount: m.difference, match_id: m.match_id });
  for (const r of open(bankRows)) mismatches.push({ kind: "in_bank_not_ledger", rows: [ref(r)], amount: r.amount });
  for (const r of open(ledgerRows)) mismatches.push({ kind: "in_ledger_not_bank", rows: [ref(r)], amount: r.amount });
  mismatches.push(...review);
  for (const x of rejected) mismatches.push({ kind: "rejected_row", rows: [{ side: x.side, file: x.file, line: x.line, id: "" }], rejected: { field: x.field, problem: x.problem, raw: x.raw } });

  const totals = checkTotals(bankRows, ledgerRows, matches, mismatches);
  trace.add({ step: "totals", ...totals });
  return { matches, mismatches, totals, settings: s, model: usage };
}

// Recomputes every total from the rows: each row is in exactly one place (a match, open, or
// review), and per currency all = matched + open + review on both sides.
export function checkTotals(bankRows: Row[], ledgerRows: Row[], matches: Match[], mismatches: Mismatch[]): Totals {
  const place = new Map<string, string[]>();
  const put = (side: string, id: string, where: string) => {
    const k = `${side}:${id}`;
    place.set(k, [...(place.get(k) ?? []), where]);
  };
  for (const m of matches) { m.bank_rows.forEach((r) => put("bank", r.id, "matched")); m.ledger_rows.forEach((r) => put("ledger", r.id, "matched")); }
  for (const x of mismatches) {
    if (x.kind === "in_bank_not_ledger" || x.kind === "in_ledger_not_bank") put(x.rows[0].side, x.rows[0].id, "open");
    if (x.kind === "needs_review") for (const r of x.rows) put(r.side, r.id, "review");
  }
  const all = [...bankRows, ...ledgerRows];
  const every_row_once = all.every((r) => (place.get(rowKey(r)) ?? []).length === 1) && place.size === all.length;
  const currencies = [...new Set(all.map((r) => r.amount.currency))].sort();
  const by_currency = currencies.map((currency) => {
    const t = (rows: Row[], where?: string) => rows.filter((r) => r.amount.currency === currency && (where === undefined || place.get(rowKey(r))?.[0] === where)).reduce((a, r) => a + r.amount.minor, 0);
    const row = {
      currency,
      bank_all: t(bankRows), bank_matched: t(bankRows, "matched"), bank_open: t(bankRows, "open"), bank_review: t(bankRows, "review"),
      ledger_all: t(ledgerRows), ledger_matched: t(ledgerRows, "matched"), ledger_open: t(ledgerRows, "open"), ledger_review: t(ledgerRows, "review"),
      holds: false,
    };
    row.holds = row.bank_all === row.bank_matched + row.bank_open + row.bank_review && row.ledger_all === row.ledger_matched + row.ledger_open + row.ledger_review;
    return row;
  });
  // Each match's stored totals and difference must equal a recomputation from its rows.
  const byId = new Map(all.map((r) => [rowKey(r), r]));
  const matchesHold = matches.every((m) => {
    const b = m.bank_rows.reduce((a, r) => a + byId.get(`bank:${r.id}`)!.amount.minor, 0);
    const l = m.ledger_rows.reduce((a, r) => a + byId.get(`ledger:${r.id}`)!.amount.minor, 0);
    return b === m.bank_total.minor && l === m.ledger_total.minor && b - l === m.difference.minor;
  });
  return { by_currency, every_row_once, holds: every_row_once && matchesHold && by_currency.every((c) => c.holds) };
}
