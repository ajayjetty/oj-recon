// Groups proposals that share a row, then finds, for each group, every set of non-overlapping
// proposals that covers the most rows. One such set: code accepts it. More than one: ambiguous.
import type { Proposal, Row } from "./types.ts";

export const rowKey = (r: Row) => `${r.side}:${r.id}`;
const rowsOf = (p: Proposal) => [...p.bank, ...p.ledger];

export interface Group {
  proposals: Proposal[];
  rows: Row[];
}

export interface Resolution {
  accepted: Proposal[];
  ambiguous: (Group & { reason: "several_equal_answers" | "too_many_options_to_list" })[];
}

// Search effort for one group. A group that needs more is not guessed: its rows go to review.
const SEARCH_STEPS = 2_000_000;

export function groupProposals(proposals: Proposal[]): Group[] {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(k, r);
    return r;
  };
  for (const p of proposals) for (const r of rowsOf(p)) if (!parent.has(rowKey(r))) parent.set(rowKey(r), rowKey(r));
  for (const p of proposals) {
    const ks = rowsOf(p).map(rowKey);
    for (const k of ks.slice(1)) parent.set(find(k), find(ks[0]));
  }
  const groups = new Map<string, Group>();
  for (const p of proposals) {
    const root = find(rowKey(rowsOf(p)[0]));
    const g = groups.get(root) ?? { proposals: [], rows: [] };
    g.proposals.push(p);
    groups.set(root, g);
  }
  for (const g of groups.values()) {
    const seen = new Map<string, Row>();
    for (const p of g.proposals) for (const r of rowsOf(p)) seen.set(rowKey(r), r);
    g.rows = [...seen.values()].sort((a, b) => rowKey(a).localeCompare(rowKey(b)));
  }
  return [...groups.values()].sort((a, b) => rowKey(a.rows[0]).localeCompare(rowKey(b.rows[0])));
}

// Best covers of one group: the sets of non-overlapping proposals with the most rows covered.
// Returns at most two (enough to know whether the answer is unique), or null if the search
// needed more steps than SEARCH_STEPS.
export function bestCovers(g: Group): Proposal[][] | null {
  const ps = g.proposals;
  const sizes = ps.map((p) => rowsOf(p).length);
  const proposalKeys = ps.map((p) => rowsOf(p).map(rowKey));
  const suffix = new Array<number>(ps.length + 1).fill(0);
  for (let i = ps.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + sizes[i];
  let best = 0;
  let covers: Proposal[][] = [];
  let steps = 0;
  const used = new Set<string>();
  const chosen: Proposal[] = [];
  const stack: { i: number; covered: number; undo?: boolean }[] = [{ i: 0, covered: 0 }];
  while (stack.length > 0) {
    const frame = stack.pop()!;
    if (frame.undo) {
      chosen.pop();
      for (const k of proposalKeys[frame.i]) used.delete(k);
      continue;
    }
    if (++steps > SEARCH_STEPS) return null;
    if (frame.covered + suffix[frame.i] < best) continue;
    if (frame.i === ps.length) {
      if (frame.covered > best) { best = frame.covered; covers = [[...chosen]]; }
      else if (frame.covered === best && covers.length < 2) covers.push([...chosen]);
      continue;
    }
    stack.push({ i: frame.i + 1, covered: frame.covered });
    const keys = proposalKeys[frame.i];
    if (keys.every((k) => !used.has(k))) {
      for (const k of keys) used.add(k);
      chosen.push(ps[frame.i]);
      stack.push({ i: frame.i, covered: 0, undo: true });
      stack.push({ i: frame.i + 1, covered: frame.covered + sizes[frame.i] });
    }
  }
  return covers;
}

export function resolve(proposals: Proposal[]): Resolution {
  const out: Resolution = { accepted: [], ambiguous: [] };
  for (const g of groupProposals(proposals)) {
    const covers = bestCovers(g);
    if (covers === null) out.ambiguous.push({ ...g, reason: "too_many_options_to_list" });
    else if (covers.length === 1) out.accepted.push(...covers[0]);
    else out.ambiguous.push({ ...g, reason: "several_equal_answers" });
  }
  return out;
}
