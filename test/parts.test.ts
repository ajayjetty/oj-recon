import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmount, formatMoney, sum } from "../src/money.ts";
import { parseDate } from "../src/dates.ts";
import { parseCsv } from "../src/csv.ts";
import { ingest } from "../src/ingest.ts";
import { passDifference, passGroups, passOneToOne, passReversal } from "../src/passes.ts";
import { resolve } from "../src/resolve.ts";
import { DEFAULT_SETTINGS, type Row } from "../src/types.ts";
import { reportMd } from "../src/report.ts";
import type { ReconResult } from "../src/engine.ts";

test("amounts are read digit by digit into minor units", () => {
  assert.deepEqual(parseAmount("1,234.56", "USD"), { ok: true, minor: 123456 });
  assert.deepEqual(parseAmount("(1,234.56)", "USD"), { ok: true, minor: -123456 });
  assert.deepEqual(parseAmount("-0.10", "USD"), { ok: true, minor: -10 });
  assert.deepEqual(parseAmount("12", "USD"), { ok: true, minor: 1200 });
  assert.deepEqual(parseAmount("1.234,5", "EUR", ","), { ok: true, minor: 123450 });
  assert.deepEqual(parseAmount("1500", "JPY"), { ok: true, minor: 1500 });
  assert.deepEqual(parseAmount("1.5", "JPY"), { ok: false, problem: "too_many_decimals" });
  assert.deepEqual(parseAmount("1.2345", "USD"), { ok: false, problem: "too_many_decimals" });
  assert.deepEqual(parseAmount("see branch", "USD"), { ok: false, problem: "not_a_figure" });
  assert.deepEqual(parseAmount("", "USD"), { ok: false, problem: "empty" });
  assert.deepEqual(parseAmount("0.1", "KWD"), { ok: true, minor: 100 });
  // 0.1 + 0.2 in floating point is 0.30000000000000004; here it is exact.
  assert.equal(sum([{ minor: 10, currency: "USD" }, { minor: 20, currency: "USD" }], "USD").minor, 30);
  assert.throws(() => sum([{ minor: 10, currency: "EUR" }], "USD"));
  assert.equal(formatMoney({ minor: -123456, currency: "USD" }), "-1,234.56 USD");
  assert.equal(formatMoney({ minor: 5, currency: "USD" }), "0.05 USD");
});

test("dates follow the stated format and are never guessed", () => {
  const a = parseDate("03/04/2026", "DD/MM/YYYY");
  const b = parseDate("03/04/2026", "MM/DD/YYYY");
  assert.ok(a.ok && b.ok);
  if (a.ok && b.ok) { assert.equal(a.iso, "2026-04-03"); assert.equal(b.iso, "2026-03-04"); }
  assert.deepEqual(parseDate("31/02/2026", "DD/MM/YYYY"), { ok: false, problem: "no_such_date" });
  assert.deepEqual(parseDate("2026-03-04", "DD/MM/YYYY"), { ok: false, problem: "wrong_shape" });
  const c = parseDate("2026-03-04", "YYYY-MM-DD"); const d = parseDate("2026-03-09", "YYYY-MM-DD");
  assert.ok(c.ok && d.ok && d.day - c.day === 5);
});

test("csv keeps quoted commas, doubled quotes and line numbers", () => {
  const rows = parseCsv('a,b\n"1,5","say ""hi"""\n\nx,"two\nlines"\nlast,row');
  assert.deepEqual(rows.map((r) => r.line), [1, 2, 4, 6]);
  assert.deepEqual(rows[1].cells, ["1,5", 'say "hi"']);
  assert.deepEqual(rows[2].cells, ["x", "two\nlines"]);
});

test("ingest types rows and reports every bad row with its line", () => {
  const text = "TxnId,Posted,Details,Debit,Credit\nT1,01/05/2026,FEE,15.00,\nT2,02/05/2026,DEP,,\"1,000.00\"\nT3,31/02/2026,BAD DATE,1.00,\nT4,03/05/2026,BOTH,1.00,2.00\nT1,04/05/2026,DUP ID,,3.00\n";
  const r = ingest(text, "bank.csv", "bank", { columns: { id: "TxnId", date: "Posted", description: "Details", debit: "Debit", credit: "Credit" }, date_format: "DD/MM/YYYY", currency: "USD" });
  assert.deepEqual(r.rows.map((x) => [x.id, x.date, x.amount.minor]), [["T1", "2026-05-01", -1500], ["T2", "2026-05-02", 100000]]);
  assert.deepEqual(r.rejected.map((x) => [x.line, x.problem]), [[4, "no_such_date"], [5, "debit_and_credit_both_filled"], [6, "duplicate_id"]]);
  const missing = ingest("a,b\n1,2\n", "x.csv", "bank", { columns: { date: "Posted", amount: "Amt" }, date_format: "YYYY-MM-DD", currency: "USD" });
  assert.equal(missing.rows.length, 0);
  assert.ok(missing.header_problems.length >= 2);
});

let n = 0;
const row = (side: "bank" | "ledger", date: string, minor: number, currency = "USD"): Row => {
  const d = parseDate(date, "YYYY-MM-DD");
  if (!d.ok) throw new Error("bad test date");
  return { side, id: `${side === "bank" ? "B" : "L"}${++n}`, file: `${side}.csv`, line: n, date: d.iso, day: d.day, amount: { minor, currency }, description: "" };
};
const s = DEFAULT_SETTINGS;

test("report lists at most ten review options and points to matches.json for the rest", () => {
  const reportWithOptions = (count: number) => {
    const result: ReconResult = {
      matches: [],
      mismatches: [{
        kind: "needs_review",
        rows: [{ side: "bank", file: "bank.csv", line: 2, id: "B1" }],
        review: {
          reason: "several_equal_answers",
          options: Array.from({ length: count }, (_, i) => ({
            option: i + 1,
            kind: "exact",
            bank: [`B${i + 1}`],
            ledger: [`L${i + 1}`],
          })),
        },
      }],
      totals: { by_currency: [], every_row_once: true, holds: true },
      settings: s,
      model: { name: "none", calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 },
    };
    return reportMd(result);
  };

  const tenOptions = reportWithOptions(10);
  assert.ok(tenOptions.includes("10) bank B10 with ledger L10"));
  assert.ok(!tenOptions.includes("more, all in matches.json"));

  const elevenOptions = reportWithOptions(11);
  assert.ok(elevenOptions.includes("10) bank B10 with ledger L10"));
  assert.ok(!elevenOptions.includes("11) bank B11 with ledger L11"));
  assert.ok(elevenOptions.includes(", and 1 more, all in matches.json"));

  const denseOptions = reportWithOptions(27405);
  assert.ok(denseOptions.includes("10) bank B10 with ledger L10"));
  assert.ok(!denseOptions.includes("11) bank B11 with ledger L11"));
  assert.ok(!denseOptions.includes("27405) bank B27405 with ledger L27405"));
  assert.ok(denseOptions.includes(", and 27395 more, all in matches.json"));
  const reviewLine = denseOptions.split("\n").find((l) => l.includes("bank B1 (bank.csv line 2)")) ?? "";
  assert.ok(reviewLine.length < 400);
});

test("pass 1 never crosses currency or sign, and respects the window", () => {
  const b = [row("bank", "2026-03-10", 5000), row("bank", "2026-03-10", -5000), row("bank", "2026-03-10", 7000, "EUR")];
  const l = [row("ledger", "2026-03-10", 5000), row("ledger", "2026-03-20", -5000), row("ledger", "2026-03-10", 7000, "USD")];
  const p = passOneToOne(b, l, s);
  assert.equal(p.length, 1);
  assert.equal(p[0].kind, "exact");
});

test("pass 2 finds a batch deposit and a split payment", () => {
  const b = [row("bank", "2026-03-12", 6000), row("bank", "2026-03-05", -700), row("bank", "2026-03-06", -300)];
  const l = [row("ledger", "2026-03-10", 1000), row("ledger", "2026-03-10", 2000), row("ledger", "2026-03-11", 3000), row("ledger", "2026-03-05", -1000)];
  const p = passGroups(b, l, s);
  assert.deepEqual(p.map((x) => [x.kind, x.bank.length, x.ledger.length]), [["one_to_many", 1, 3], ["many_to_one", 2, 1]]);
});

test("pass 3 takes a fee only when the bank side is lower and within the percent", () => {
  const b = [row("bank", "2026-03-11", 97000), row("bank", "2026-03-11", 103000), row("bank", "2026-03-11", -102500)];
  const l = [row("ledger", "2026-03-10", 100000), row("ledger", "2026-03-10", 50000), row("ledger", "2026-03-10", -100000)];
  const p = passDifference(b, l, s);
  assert.deepEqual(p.map((x) => [x.bank[0].amount.minor, x.ledger[0].amount.minor]), [[97000, 100000], [-102500, -100000]]);
});

test("pass 4 pairs a payment with its return on the same side", () => {
  const b = [row("bank", "2026-03-11", -4000), row("bank", "2026-03-13", 4000), row("bank", "2026-03-30", 4000)];
  const p = passReversal(b, [], s);
  assert.equal(p.length, 1);
  assert.equal(p[0].kind, "reversal_pair_bank");
});

test("resolve accepts a unique best cover and holds equal answers for review", () => {
  const b1 = row("bank", "2026-03-11", 5000); const b2 = row("bank", "2026-03-12", 5000);
  const l1 = row("ledger", "2026-03-10", 5000); const l2 = row("ledger", "2026-03-12", 5000);
  const amb = resolve(passOneToOne([b1, b2], [l1, l2], s));
  assert.equal(amb.accepted.length, 0);
  assert.equal(amb.ambiguous.length, 1);
  // b3 can only take l3, so b4 must take l4: one best answer, accepted by code.
  const b3 = row("bank", "2026-03-01", 9000); const b4 = row("bank", "2026-03-04", 9000);
  const l3 = row("ledger", "2026-03-01", 9000); const l4 = row("ledger", "2026-03-08", 9000);
  const one = resolve(passOneToOne([b3, b4], [l3, l4], s));
  assert.equal(one.ambiguous.length, 0);
  assert.deepEqual(one.accepted.map((p) => [p.bank[0].id, p.ledger[0].id]).sort(), [[b3.id, l3.id], [b4.id, l4.id]].sort());
});
