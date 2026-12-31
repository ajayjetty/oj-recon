// One call that reads both files with a settings file and reconciles them.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { ingest, type SideConfig } from "./ingest.ts";
import { reconcile, type ReconResult } from "./engine.ts";
import { DEFAULT_SETTINGS, type Settings } from "./types.ts";
import type { Chooser } from "./model.ts";
import { Trace } from "./trace.ts";
import { DATE_FORMATS, type DateFormat } from "./dates.ts";

export interface RunSettings {
  bank: SideConfig;
  ledger: SideConfig;
  matching?: Partial<Settings>;
}

export class SetupError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateSideConfig(side: unknown, name: string): asserts side is SideConfig {
  if (!isRecord(side)) {
    throw new SetupError(`settings must contain a valid "${name}" configuration.`);
  }

  const columns = side.columns;

  if (!isRecord(columns)) {
    throw new SetupError(`settings "${name}.columns" must be an object.`);
  }

  if (typeof columns.date !== "string" || !columns.date.trim()) {
    throw new SetupError(`settings "${name}.columns.date" must be a non-empty column name.`);
  }

  const hasAmount = typeof columns.amount === "string" && columns.amount.trim() !== "";
  const hasDebit = typeof columns.debit === "string" && columns.debit.trim() !== "";
  const hasCredit = typeof columns.credit === "string" && columns.credit.trim() !== "";

  if (!hasAmount && !(hasDebit && hasCredit)) {
    throw new SetupError(
      `settings "${name}.columns" must define "amount" or both "debit" and "credit".`,
    );
  }

  if (
    typeof side.date_format !== "string" ||
    !DATE_FORMATS.includes(side.date_format as DateFormat)
  ) {
    throw new SetupError(
      `settings "${name}.date_format" must be one of ${DATE_FORMATS.join(", ")}.`,
    );
  }

  if (
    side.currency !== undefined &&
    (typeof side.currency !== "string" || !side.currency.trim())
  ) {
    throw new SetupError(`settings "${name}.currency" must be a non-empty string.`);
  }

  if (
    columns.currency === undefined &&
    side.currency === undefined
  ) {
    throw new SetupError(
      `settings "${name}" must define a currency column or a default currency.`,
    );
  }

  if (side.decimal !== undefined && side.decimal !== "." && side.decimal !== ",") {
    throw new SetupError(`settings "${name}.decimal" must be "." or ",".`);
  }

  if (side.flip_sign !== undefined && typeof side.flip_sign !== "boolean") {
    throw new SetupError(`settings "${name}.flip_sign" must be true or false.`);
  }

  for (const key of [
    "id",
    "description",
    "amount",
    "debit",
    "credit",
    "currency",
    "counterparty",
    "reference",
  ]) {
    const value = columns[key];
    if (value !== undefined && (typeof value !== "string" || !value.trim())) {
      throw new SetupError(
        `settings "${name}.columns.${key}" must be a non-empty string.`,
      );
    }
  }
}

function validateRunSettings(value: unknown): asserts value is RunSettings {
  if (!isRecord(value)) {
    throw new SetupError("settings file must contain a JSON object.");
  }

  validateSideConfig(value.bank, "bank");
  validateSideConfig(value.ledger, "ledger");

  if (
    value.matching !== undefined &&
    value.matching !== null &&
    !isRecord(value.matching)
  ) {
    throw new SetupError('settings "matching" must be an object.');
  }
}

export function loadSettings(path: string): RunSettings {
  let contents: string;

  try {
    contents = readFileSync(path, "utf8");
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      throw new SetupError(`Settings file "${path}" was not found.`);
    }
    throw new SetupError(`Could not read settings file "${path}".`);
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(contents);
  } catch (e) {
    if (e instanceof SyntaxError) {
      throw new SetupError(`Settings file "${path}" contains invalid JSON.`);
    }
    throw e;
  }

  validateRunSettings(parsed);
  return parsed;
}

export async function runFiles(
  bank: { text: string; file: string },
  ledger: { text: string; file: string },
  cfg: RunSettings,
  chooser: Chooser,
  trace: Trace,
): Promise<ReconResult> {
  validateRunSettings(cfg);

  const s: Settings = { ...DEFAULT_SETTINGS, ...cfg.matching };

  for (const [k, v] of Object.entries(s)) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      throw new SetupError(`setting ${k} must be a number 0 or more`);
    }
  }

  if (!Number.isInteger(s.max_group_size) || s.max_group_size < 2) {
    throw new SetupError("setting max_group_size must be a whole number 2 or more");
  }

  const b = ingest(bank.text, basename(bank.file), "bank", cfg.bank);
  const l = ingest(ledger.text, basename(ledger.file), "ledger", cfg.ledger);

  trace.add({
    step: "read",
    side: "bank",
    file: basename(bank.file),
    rows: b.rows.length,
    rejected: b.rejected.length,
    header_problems: b.header_problems,
  });

  trace.add({
    step: "read",
    side: "ledger",
    file: basename(ledger.file),
    rows: l.rows.length,
    rejected: l.rejected.length,
    header_problems: l.header_problems,
  });

  const problems = [
    ...b.header_problems.map((p) => `bank: ${p}`),
    ...l.header_problems.map((p) => `ledger: ${p}`),
  ];

  if (problems.length) {
    throw new SetupError(problems.join("; "));
  }

  trace.add({ step: "settings", ...s, model: chooser.name });

  return reconcile(
    b.rows,
    l.rows,
    [...b.rejected, ...l.rejected],
    s,
    chooser,
    trace,
  );
}
