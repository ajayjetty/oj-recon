// One call that reads both files with a settings file and reconciles them.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { ingest, type SideConfig } from "./ingest.ts";
import { reconcile, type ReconResult } from "./engine.ts";
import { DEFAULT_SETTINGS, type Settings } from "./types.ts";
import type { Chooser } from "./model.ts";
import { Trace } from "./trace.ts";

export interface RunSettings {
  bank: SideConfig;
  ledger: SideConfig;
  matching?: Partial<Settings>;
}

export class SetupError extends Error {}

export function loadSettings(path: string): RunSettings {
  return JSON.parse(readFileSync(path, "utf8")) as RunSettings;
}

export async function runFiles(
  bank: { text: string; file: string },
  ledger: { text: string; file: string },
  cfg: RunSettings,
  chooser: Chooser,
  trace: Trace,
): Promise<ReconResult> {
  const s: Settings = { ...DEFAULT_SETTINGS, ...cfg.matching };
  for (const [k, v] of Object.entries(s)) if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new SetupError(`setting ${k} must be a number 0 or more`);
  if (!Number.isInteger(s.max_group_size) || s.max_group_size < 2) throw new SetupError("setting max_group_size must be a whole number 2 or more");
  const b = ingest(bank.text, basename(bank.file), "bank", cfg.bank);
  const l = ingest(ledger.text, basename(ledger.file), "ledger", cfg.ledger);
  trace.add({ step: "read", side: "bank", file: basename(bank.file), rows: b.rows.length, rejected: b.rejected.length, header_problems: b.header_problems });
  trace.add({ step: "read", side: "ledger", file: basename(ledger.file), rows: l.rows.length, rejected: l.rejected.length, header_problems: l.header_problems });
  const problems = [...b.header_problems.map((p) => `bank: ${p}`), ...l.header_problems.map((p) => `ledger: ${p}`)];
  if (problems.length) throw new SetupError(problems.join("; "));
  trace.add({ step: "settings", ...s, model: chooser.name });
  return reconcile(b.rows, l.rows, [...b.rejected, ...l.rejected], s, chooser, trace);
}
