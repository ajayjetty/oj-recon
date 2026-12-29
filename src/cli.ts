#!/usr/bin/env node
// oj-recon --bank bank.csv --ledger ledger.csv --settings settings.json --out out/ [--model claude-opus-5-5]

import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadSettings, runFiles, SetupError } from "./run.ts";
import { writeOutputs } from "./report.ts";
import { anthropicChooser, noModel } from "./model.ts";
import { Trace } from "./trace.ts";

function readInputFile(path: string, label: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      throw new SetupError(`${label} file "${path}" was not found.`);
    }
    throw new SetupError(`Could not read ${label} file "${path}".`);
  }
}

const { values } = parseArgs({
  options: {
    bank: { type: "string" },
    ledger: { type: "string" },
    settings: { type: "string" },
    out: { type: "string", default: "out" },
    model: { type: "string" },
    effort: { type: "string", default: "medium" },
    help: { type: "boolean", short: "h" },
  },
});

if (values.help || !values.bank || !values.ledger || !values.settings) {
  console.log(`Usage: oj-recon --bank bank.csv --ledger ledger.csv --settings settings.json [--out out] [--model claude-opus-5-5]

Reads both CSV files with the column map and matching settings in settings.json, and writes
  out/matches.json     every match and mismatch, typed
  out/mismatches.csv   one line per mismatched row, with its file and line
  out/report.md        the same in plain words, with the totals check
  out/trace.jsonl      every step of the run
Without --model, ambiguous rows go to review. With --model, ANTHROPIC_API_KEY must be set.
Nothing is posted to any ledger.`);
  process.exit(values.help ? 0 : 2);
}

try {
  mkdirSync(values.out!, { recursive: true });

  const trace = new Trace(join(values.out!, "trace.jsonl"));

  if (values.model && !process.env.ANTHROPIC_API_KEY) {
    throw new SetupError("--model needs ANTHROPIC_API_KEY");
  }

  const effort = values.effort as "low" | "medium" | "high";
  const chooser = values.model
    ? anthropicChooser(values.model, effort)
    : noModel;

  const r = await runFiles(
    {
      text: readInputFile(values.bank!, "bank CSV"),
      file: values.bank!,
    },
    {
      text: readInputFile(values.ledger!, "ledger CSV"),
      file: values.ledger!,
    },
    loadSettings(values.settings!),
    chooser,
    trace,
  );

  writeOutputs(values.out!, r);

  const n = (k: string) => r.mismatches.filter((m) => m.kind === k).length;

  console.log(
    `${r.matches.length} matched groups; ${n("in_bank_not_ledger")} bank only, ${n("in_ledger_not_bank")} ledger only, ${n("amount_difference")} with a difference, ${n("needs_review")} for review, ${n("rejected_row")} rows not read.`,
  );

  console.log(
    `Totals check ${r.totals.holds ? "holds" : "FAILS"}.${r.model.calls ? ` Model ${r.model.name}: ${r.model.calls} calls, $${r.model.cost_usd.toFixed(4)}.` : ""} Written to ${values.out}/`,
  );

  if (!r.totals.holds) process.exit(1);
} catch (e) {
  if (e instanceof SetupError) {
    console.error(`Cannot run: ${e.message}`);
    process.exit(2);
  }

  throw e;
}
