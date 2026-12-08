// The four passes. Each looks only at open rows and makes proposals that satisfy its typed rule:
// same currency, same sign, amounts and dates within the settings. No description is read.
import type { Proposal, Row, Settings } from "./types.ts";

const sign = (r: Row) => Math.sign(r.amount.minor);
const sameKind = (a: Row, b: Row) => a.amount.currency === b.amount.currency && sign(a) === sign(b);
const within = (a: Row, b: Row, s: Settings) => Math.abs(a.day - b.day) <= s.date_window_days;

// Pass 1: one bank line against one ledger entry, amounts within the tolerance, dates within the window.
export function passOneToOne(bank: Row[], ledger: Row[], s: Settings): Proposal[] {
  const out: Proposal[] = [];
  for (const b of bank) for (const l of ledger) {
    if (!sameKind(b, l) || !within(b, l, s)) continue;
    const diff = Math.abs(b.amount.minor - l.amount.minor);
    if (diff > s.amount_tolerance_minor) continue;
    out.push({ pass: 1, kind: diff === 0 && b.day === l.day ? "exact" : "tolerance", bank: [b], ledger: [l] });
  }
  return out;
}

// Every subset of 2..maxSize candidates whose sum is within tol of target. All candidates have the
// same sign as the target, so magnitudes only grow and a branch stops once it passes the target.
function subsetsSumming(cands: Row[], target: number, tol: number, maxSize: number): Row[][] {
  const t = Math.abs(target);
  const xs = [...cands].sort((a, b) => Math.abs(a.amount.minor) - Math.abs(b.amount.minor) || a.id.localeCompare(b.id));
  const found: Row[][] = [];
  const pick: Row[] = [];
  const walk = (start: number, total: number) => {
    if (pick.length >= 2 && Math.abs(total - t) <= tol) found.push([...pick]);
    if (pick.length === maxSize) return;
    for (let i = start; i < xs.length; i++) {
      const v = Math.abs(xs[i].amount.minor);
      if (total + v > t + tol) break;
      pick.push(xs[i]);
      walk(i + 1, total + v);
      pick.pop();
    }
  };
  walk(0, 0);
  return found;
}

// Pass 2: one bank line equal to several ledger entries (a batch deposit), or several bank lines
// equal to one ledger entry (a bill paid in parts).
export function passGroups(bank: Row[], ledger: Row[], s: Settings): Proposal[] {
  const out: Proposal[] = [];
  for (const b of bank) {
    const cands = ledger.filter((l) => sameKind(b, l) && within(b, l, s));
    for (const set of subsetsSumming(cands, b.amount.minor, s.amount_tolerance_minor, s.max_group_size))
      out.push({ pass: 2, kind: "one_to_many", bank: [b], ledger: set });
  }
  for (const l of ledger) {
    const cands = bank.filter((b) => sameKind(b, l) && within(b, l, s));
    for (const set of subsetsSumming(cands, l.amount.minor, s.amount_tolerance_minor, s.max_group_size))
      out.push({ pass: 2, kind: "many_to_one", bank: set, ledger: [l] });
  }
  return out;
}

// Pass 3: one to one, where the bank side is lower (money in arrives smaller, money out leaves
// larger) by more than the tolerance and at most difference_max_pct of the ledger amount.
export function passDifference(bank: Row[], ledger: Row[], s: Settings): Proposal[] {
  const out: Proposal[] = [];
  for (const b of bank) for (const l of ledger) {
    if (!sameKind(b, l) || !within(b, l, s)) continue;
    const d = b.amount.minor - l.amount.minor; // negative when the bank side is lower
    if (d >= 0 || -d <= s.amount_tolerance_minor) continue;
    if (-d * 100 > s.difference_max_pct * Math.abs(l.amount.minor)) continue;
    out.push({ pass: 3, kind: "amount_difference", bank: [b], ledger: [l] });
  }
  return out;
}

// Pass 4: two open rows on the same side that cancel out (a payment and its return).
export function passReversal(bank: Row[], ledger: Row[], s: Settings): Proposal[] {
  const out: Proposal[] = [];
  const pairs = (rows: Row[], kind: "reversal_pair_bank" | "reversal_pair_ledger") => {
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i]; const b = rows[j];
      if (a.amount.currency !== b.amount.currency || a.amount.minor + b.amount.minor !== 0 || !within(a, b, s)) continue;
      out.push(kind === "reversal_pair_bank" ? { pass: 4, kind, bank: [a, b], ledger: [] } : { pass: 4, kind, bank: [], ledger: [a, b] });
    }
  };
  pairs(bank, "reversal_pair_bank");
  pairs(ledger, "reversal_pair_ledger");
  return out;
}
