// Unit: caps turns/tokens boundaries plus the estimator branches.
import { test } from "node:test";
import assert from "node:assert/strict";

import { checkCaps, estimateTokens } from "@/core/caps";
import { DEFAULTS } from "@/core/config";
import { CliError, type ResolvedConfig } from "@/core/ports";

function config(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return {
    awsRegion: DEFAULTS.awsRegion,
    bedrockModelId: DEFAULTS.bedrockModelId,
    guardrailId: DEFAULTS.guardrailId,
    guardrailVersion: DEFAULTS.guardrailVersion,
    guardrailDeniedTopics: DEFAULTS.guardrailDeniedTopics,
    guardrailPiiAction: DEFAULTS.guardrailPiiAction,
    guardrailContentThreshold: DEFAULTS.guardrailContentThreshold,
    maxTurns: DEFAULTS.maxTurns,
    maxTokens: DEFAULTS.maxTokens,
    budgetName: DEFAULTS.budgetName,
    budgetAmount: DEFAULTS.budgetAmount,
    budgetCurrency: DEFAULTS.budgetCurrency,
    sessionDbPath: DEFAULTS.sessionDbPath,
    webDistDir: DEFAULTS.webDistDir,
    ...overrides,
  };
}

function failsNaming(fn: () => void, key: string): void {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof CliError);
    assert.equal(error.exitCode, 2);
    assert.ok(error.message.includes(key));
    assert.equal(error.key, key);
    return;
  }
  assert.fail(`expected failure naming ${key}`);
}

test("estimateTokens: empty prompt costs the minimum of 1", () => {
  assert.equal(estimateTokens(""), 1);
});

test("estimateTokens: short prompt costs 1", () => {
  assert.equal(estimateTokens("abcd"), 1);
});

test("estimateTokens: five chars round up to 2", () => {
  assert.equal(estimateTokens("abcde"), 2);
});

test("checkCaps: one turn inside caps passes", () => {
  checkCaps("hello", 1, config());
});

test("checkCaps: turns exactly at the cap pass (boundary)", () => {
  checkCaps("hello", DEFAULTS.maxTurns, config());
});

test("checkCaps: non-positive and non-integer turns exit 2", () => {
  failsNaming(() => checkCaps("hello", 0, config()), "MAX_TURNS");
  failsNaming(() => checkCaps("hello", -1, config()), "MAX_TURNS");
  failsNaming(() => checkCaps("hello", 1.5, config()), "MAX_TURNS");
  failsNaming(() => checkCaps("hello", Number.NaN, config()), "MAX_TURNS");
});

test("checkCaps: turns over the cap exit 2 naming MAX_TURNS", () => {
  failsNaming(
    () => checkCaps("hello", DEFAULTS.maxTurns + 1, config()),
    "MAX_TURNS",
  );
});

test("checkCaps: prompt exactly at the token cap passes (boundary)", () => {
  const prompt = "x".repeat(DEFAULTS.maxTokens * 4);
  assert.equal(estimateTokens(prompt), DEFAULTS.maxTokens);
  checkCaps(prompt, 1, config());
});

test("checkCaps: prompt over the token cap exits 2 naming MAX_TOKENS", () => {
  const prompt = "x".repeat(DEFAULTS.maxTokens * 4 + 1);
  failsNaming(() => checkCaps(prompt, 1, config()), "MAX_TOKENS");
});

test("checkCaps: smaller custom cap rejects a prompt the default allows", () => {
  const prompt = "x".repeat(101 * 4);
  checkCaps(prompt, 1, config());
  failsNaming(
    () => checkCaps(prompt, 1, config({ maxTokens: 100 })),
    "MAX_TOKENS",
  );
});
