import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateCostUsd } from "../src/model.ts";

test("unknown model price returns null", () => {
  assert.equal(estimateCostUsd("unknown-model-id", 1000, 500), null);
});

test("known model price is calculated correctly", () => {
  assert.equal(estimateCostUsd("claude-sonnet-5-5", 1_000_000, 1_000_000), 12);
});
