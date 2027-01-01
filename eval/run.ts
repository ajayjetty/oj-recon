// Runs one golden set three ways (baseline, engine with model off, and optionally engine with the
// model on) and writes the scores to eval/results/<set>-<date>-<engine>.json.
// Usage: node eval/run.ts --set dev [--model claude-opus-5-5] [--effort medium]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ingest } from "../src/ingest.ts";
import { reconcile } from "../src/engine.ts";
import { anthropicChooser, noModel, type Chooser } from "../src/model.ts";
import { loadSettings } from "../src/run.ts";
import { Trace } from "../src/trace.ts";
import { writeOutputs } from "../src/report.ts";
import { DEFAULT_SETTINGS } from "../src/types.ts";
import { baseline } from "./baseline.ts";
import { score, type Key, type Score } from "./score.ts";

const { values } = parseArgs({ options: { set: { type: "string", default: "dev" }, model: { type: "string" }, effort: { type: "string", default: "medium" } } });
const dir = join("data", values.set!);
const cfg = loadSettings(join(dir, "settings.json"));
const key = JSON.parse(readFileSync(join(dir, "key.json"), "utf8")) as Key;
const b = ingest(readFileSync(join(dir, "bank.csv"), "utf8"), "bank.csv", "bank", cfg.bank);
const l = ingest(readFileSync(join(dir, "ledger.csv"), "utf8"), "ledger.csv", "ledger", cfg.ledger);
const rejected = [...b.rejected, ...l.rejected];
const currencies = new Map([...b.rows, ...l.rows].map((r) => [`${r.side}:${r.id}`, r.amount.currency]));
const s = { ...DEFAULT_SETTINGS, ...cfg.matching };
const stamp = new Date().toISOString().slice(0, 10);
mkdirSync("eval/results", { recursive: true });

const line = (name: string, x: Score) =>
  `${name.padEnd(22)} precision ${x.group_precision.toFixed(3)}  recall ${x.group_recall.toFixed(3)}  open-row recall ${x.open_row_recall.toFixed(3)}  difference ${x.difference_correct}/${x.difference_groups}  wrong ${x.wrong_matches}  review rows ${x.rows_in_review}  undecidable matched ${x.matches_on_undecidable_rows}  money ${x.money_check_holds ? "holds" : "FAILS"}  cross-currency ${x.cross_currency_matches}`;

const base = score(baseline(b.rows, l.rows, rejected), key, currencies);
console.log(line("baseline", base));

const runEngine = async (chooser: Chooser, tag: string) => {
  const out = join("out", `${values.set}-${tag}`);
  mkdirSync(out, { recursive: true });
  const trace = new Trace(join(out, "trace.jsonl"));
  const r = await reconcile(b.rows, l.rows, rejected, s, chooser, trace);
  writeOutputs(out, r);
  return r;
};

const off = await runEngine(noModel, "model-off");
const offScore = score(off, key, currencies);
console.log(line("engine, model off", offScore));

const record: Record<string, unknown> = { date: stamp, set: values.set, settings: s, baseline: base, model_off: offScore };
if (values.model) {
  if (!process.env.ANTHROPIC_API_KEY) { console.error("--model needs ANTHROPIC_API_KEY"); process.exit(2); }
  const on = await runEngine(anthropicChooser(values.model, values.effort as "low" | "medium" | "high"), "model-on");
  const onScore = score(on, key, currencies);
  console.log(line(`engine, ${values.model}`, onScore));
  console.log(`model: ${on.model.calls} calls, ${on.model.input_tokens} input tokens, ${on.model.output_tokens} output tokens, ${on.model.cost_usd === null ? "cost unknown" : `$${on.model.cost_usd.toFixed(4)}`}`);
  record.model_on = { ...onScore, model: values.model, effort: values.effort, usage: on.model };
}
const file = join("eval/results", `${values.set}-${stamp}-${values.model ?? "model-off"}.json`);
writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
console.log(`written ${file}`);
