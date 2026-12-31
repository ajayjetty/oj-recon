import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const validSettings = join(projectRoot, "data", "dev", "settings.json");
const validBank = join(projectRoot, "data", "dev", "bank.csv");
const validLedger = join(projectRoot, "data", "dev", "ledger.csv");

function runCli(args: string[]) {
  const tempDir = mkdtempSync(join(tmpdir(), "oj-recon-test-"));

  try {
    const outDir = join(tempDir, "out");

    const result = spawnSync(
      process.execPath,
      [
        "src/cli.ts",
        ...args,
        "--out",
        outDir,
      ],
      {
        cwd: projectRoot,
        encoding: "utf8",
      },
    );

    return {
      status: result.status,
      output: result.stdout + result.stderr,
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

test("missing settings file produces a friendly error", () => {
  const result = runCli([
    "--bank", validBank,
    "--ledger", validLedger,
    "--settings", "missing-settings.json",
  ]);

  assert.equal(result.status, 2);
  assert.match(result.output, /Settings file "missing-settings.json" was not found/);
  assert.doesNotMatch(result.output, /at loadSettings/);
});

test("invalid JSON settings produce a friendly error", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "oj-recon-json-"));

  try {
    const badSettings = join(tempDir, "bad-settings.json");
    writeFileSync(badSettings, "{invalid-json}");

    const result = runCli([
      "--bank", validBank,
      "--ledger", validLedger,
      "--settings", badSettings,
    ]);

    assert.equal(result.status, 2);
    assert.match(result.output, /contains invalid JSON/);
    assert.doesNotMatch(result.output, /SyntaxError/);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("incomplete settings produce a friendly error", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "oj-recon-config-"));

  try {
    const incompleteSettings = join(tempDir, "settings.json");
    writeFileSync(incompleteSettings, "{}");

    const result = runCli([
      "--bank", validBank,
      "--ledger", validLedger,
      "--settings", incompleteSettings,
    ]);

    assert.equal(result.status, 2);
    assert.match(result.output, /valid "bank" configuration/);
    assert.doesNotMatch(result.output, /TypeError/);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("missing bank CSV produces a friendly error", () => {
  const result = runCli([
    "--bank", "missing-bank.csv",
    "--ledger", validLedger,
    "--settings", validSettings,
  ]);

  assert.equal(result.status, 2);
  assert.match(result.output, /bank CSV file "missing-bank.csv" was not found/);
  assert.doesNotMatch(result.output, /at readFileSync/);
});

test("missing ledger CSV produces a friendly error", () => {
  const result = runCli([
    "--bank", validBank,
    "--ledger", "missing-ledger.csv",
    "--settings", validSettings,
  ]);

  assert.equal(result.status, 2);
  assert.match(result.output, /ledger CSV file "missing-ledger.csv" was not found/);
  assert.doesNotMatch(result.output, /at readFileSync/);
});
