import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ingest } from "../src/ingest.ts";
import { reconcile } from "../src/engine.ts";
import { noModel, type Chooser } from "../src/model.ts";
import { loadSettings } from "../src/run.ts";
import { Trace } from "../src/trace.ts";
import { DEFAULT_SETTINGS } from "../src/types.ts";
import { score, type Key } from "../eval/score.ts";
import { baseline } from "../eval/baseline.ts";
import { makeServer } from "../web/server.ts";

const load = (set: string) => {
  const dir = join(import.meta.dirname, "..", "data", set);
  const cfg = loadSettings(join(dir, "settings.json"));
  const b = ingest(readFileSync(join(dir, "bank.csv"), "utf8"), "bank.csv", "bank", cfg.bank);
  const l = ingest(readFileSync(join(dir, "ledger.csv"), "utf8"), "ledger.csv", "ledger", cfg.ledger);
  const key = JSON.parse(readFileSync(join(dir, "key.json"), "utf8")) as Key;
  const currencies = new Map([...b.rows, ...l.rows].map((r) => [`${r.side}:${r.id}`, r.amount.currency]));
  return { b, l, key, currencies, s: { ...DEFAULT_SETTINGS, ...cfg.matching } };
};

test("dev set, model off: no wrong match, every open row listed, totals hold", async () => {
  const { b, l, key, currencies, s } = load("dev");
  const r = await reconcile(b.rows, l.rows, [...b.rejected, ...l.rejected], s, noModel, new Trace());
  const x = score(r, key, currencies);
  assert.equal(x.wrong_matches, 0);
  assert.equal(x.open_row_recall, 1);
  assert.equal(x.difference_accuracy, 1);
  assert.equal(x.cross_currency_matches, 0);
  assert.equal(x.matches_on_undecidable_rows, 0);
  assert.equal(x.rejected_rows_listed, x.rejected_rows_in_key);
  assert.ok(r.totals.holds);
  const base = score(baseline(b.rows, l.rows, [...b.rejected, ...l.rejected]), key, currencies);
  assert.ok(x.group_recall > base.group_recall);
});

// A stand-in chooser that answers from the key, to test what code does with model picks.
const keyChooser = (key: Key): Chooser => ({
  name: "stand-in",
  async choose(req) {
    const want = new Set(key.groups.map((g) => `${g.bank.join("+")}|${g.ledger.join("+")}`));
    const picks = req.options.filter((o) => want.has(`${o.proposal.bank.map((r) => r.id).sort().join("+")}|${o.proposal.ledger.map((r) => r.id).sort().join("+")}`))
      .map((o) => ({ option: o.option, bank_words: o.proposal.bank[0]?.description.slice(0, 6) ?? "", ledger_field: "reference" }));
    return { picks, none_reason: picks.length ? null : "no clue", usage: { model: "stand-in", input_tokens: 0, output_tokens: 0, cost_usd: 0 }, schema_ok: true };
  },
});

test("dev set, right picks: every group found, undecidable rows still in review", async () => {
  const { b, l, key, currencies, s } = load("dev");
  const r = await reconcile(b.rows, l.rows, [...b.rejected, ...l.rejected], s, keyChooser(key), new Trace());
  const x = score(r, key, currencies);
  assert.equal(x.group_recall, 1);
  assert.equal(x.wrong_matches, 0);
  assert.equal(x.undecidable_rows_in_review, x.undecidable_rows);
  assert.ok(r.totals.holds);
});

test("code refuses model picks that overlap or do not exist", async () => {
  const { b, l, s } = load("dev");
  const greedy: Chooser = {
    name: "greedy",
    async choose(req) {
      return { picks: [...req.options.map((o) => ({ option: o.option, bank_words: "", ledger_field: "" })), { option: 999, bank_words: "", ledger_field: "" }], none_reason: null, usage: null, schema_ok: true };
    },
  };
  const trace = new Trace();
  const r = await reconcile(b.rows, l.rows, [...b.rejected, ...l.rejected], s, greedy, trace);
  const refused = trace.events.filter((e) => e.step === "model").flatMap((e) => e.refused as string[]);
  assert.ok(refused.some((x) => x.includes("does not exist")));
  assert.ok(refused.some((x) => x.includes("shares a row")));
  assert.ok(r.totals.holds);
  assert.ok(r.totals.every_row_once);
});

test("demo page serves and runs the demo files", async () => {
  const server = makeServer().listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  const port = (server.address() as { port: number }).port;
  try {
    const page = await fetch(`http://127.0.0.1:${port}/`).then((x) => x.text());
    assert.ok(page.includes("<title>OJ Recon</title>"));
    assert.ok(!page.includes("\u2014"));
    const files = await fetch(`http://127.0.0.1:${port}/api/demo-files`).then((x) => x.json()) as { bank: string; ledger: string; settings: string };
    const res = await fetch(`http://127.0.0.1:${port}/api/run`, { method: "POST", body: JSON.stringify(files) }).then((x) => x.json()) as { result: { totals: { holds: boolean }; matches: unknown[] } };
    assert.ok(res.result.totals.holds);
    assert.ok(res.result.matches.length > 0);
    const bad = await fetch(`http://127.0.0.1:${port}/api/run`, { method: "POST", body: JSON.stringify({ ...files, settings: '{"bank":{"columns":{"date":"nope","amount":"x"},"date_format":"YYYY-MM-DD","currency":"USD"},"ledger":{"columns":{"date":"date","amount":"amount","currency":"currency"},"date_format":"YYYY-MM-DD"}}' }) });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});

test("demo page refuses requests that come from another site", async () => {
  const server = makeServer().listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  const port = (server.address() as { port: number }).port;
  try {
    const files = await fetch(`http://127.0.0.1:${port}/api/demo-files`).then((x) => x.json());
    const body = JSON.stringify(files);
    const same = await fetch(`http://127.0.0.1:${port}/api/run`, { method: "POST", body, headers: { origin: `http://127.0.0.1:${port}` } });
    assert.equal(same.status, 200);
    const other = await fetch(`http://127.0.0.1:${port}/api/run`, { method: "POST", body, headers: { origin: "https://example.test" } });
    assert.equal(other.status, 403);
    const nullOrigin = await fetch(`http://127.0.0.1:${port}/api/run`, { method: "POST", body, headers: { origin: "null" } });
    assert.equal(nullOrigin.status, 403);
  } finally {
    server.close();
  }
});
