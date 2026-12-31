// Unit: load_config defaults, overrides, and bad-input-per-key.
// Every reachable branch has a positive and a negative test.
import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULTS, load_config, type EnvRecord } from "@/core/config";
import { CliError, type ModelAllowlist } from "@/core/ports";

const SNAPSHOT: ModelAllowlist = {
  defaultModel: "amazon.nova-micro-v1:0",
  textModels: ["amazon.nova-micro-v1:0", "meta.llama3-1-8b-instruct-v1:0"],
};
const EMPTY_ALLOWLIST: ModelAllowlist = { defaultModel: "", textModels: [] };
const SOURCE = "config/model-allowlist.json";

function load(env: EnvRecord, allowlist: ModelAllowlist = SNAPSHOT): unknown {
  return load_config(env, allowlist, SOURCE);
}

function failsWith(
  fn: () => unknown,
  exitCode: 2 | 3 | 4,
  key: string,
): CliError {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof CliError, "expected a CliError");
    assert.equal(error.exitCode, exitCode);
    assert.ok(
      error.message.includes(key),
      `message ${JSON.stringify(error.message)} names ${key}`,
    );
    assert.equal(error.key, key);
    return error;
  }
  assert.fail(`expected failure naming ${key}`);
}

test("defaults: empty env resolves every documented default", () => {
  const config = load_config({}, EMPTY_ALLOWLIST, SOURCE);
  assert.equal(config.awsRegion, DEFAULTS.awsRegion);
  assert.equal(config.bedrockModelId, DEFAULTS.bedrockModelId);
  assert.equal(config.guardrailId, DEFAULTS.guardrailId);
  assert.equal(config.guardrailVersion, DEFAULTS.guardrailVersion);
  assert.equal(config.guardrailDeniedTopics, DEFAULTS.guardrailDeniedTopics);
  assert.equal(config.guardrailPiiAction, DEFAULTS.guardrailPiiAction);
  assert.equal(
    config.guardrailContentThreshold,
    DEFAULTS.guardrailContentThreshold,
  );
  assert.equal(config.maxTurns, DEFAULTS.maxTurns);
  assert.equal(config.maxTokens, DEFAULTS.maxTokens);
  assert.equal(config.budgetName, DEFAULTS.budgetName);
  assert.equal(config.budgetAmount, DEFAULTS.budgetAmount);
  assert.equal(config.budgetCurrency, DEFAULTS.budgetCurrency);
  assert.equal(config.sessionDbPath, DEFAULTS.sessionDbPath);
  assert.equal(config.webDistDir, DEFAULTS.webDistDir);
});

test("defaults: empty-string values fall back to defaults", () => {
  const config = load_config(
    { AWS_REGION: "", MAX_TURNS: "", GUARDRAIL_ID: "" },
    EMPTY_ALLOWLIST,
    SOURCE,
  );
  assert.equal(config.awsRegion, DEFAULTS.awsRegion);
  assert.equal(config.maxTurns, DEFAULTS.maxTurns);
  assert.equal(config.guardrailId, DEFAULTS.guardrailId);
});

test("overrides: region and approved model resolve from env (S6)", () => {
  const config = load_config(
    {
      AWS_REGION: "eu-west-1",
      BEDROCK_MODEL_ID: "meta.llama3-1-8b-instruct-v1:0",
    },
    SNAPSHOT,
    SOURCE,
  );
  assert.equal(config.awsRegion, "eu-west-1");
  assert.equal(config.bedrockModelId, "meta.llama3-1-8b-instruct-v1:0");
});

test("overrides: allowlist default model used when env model is absent", () => {
  const config = load_config({}, SNAPSHOT, SOURCE);
  assert.equal(config.bedrockModelId, "amazon.nova-micro-v1:0");
});

test("overrides: empty allowlist skips membership check", () => {
  const config = load_config(
    { BEDROCK_MODEL_ID: "custom-model-1" },
    EMPTY_ALLOWLIST,
    SOURCE,
  );
  assert.equal(config.bedrockModelId, "custom-model-1");
});

test("bad input: unknown model exits 2 naming the allowlist source (S6)", () => {
  const error = failsWith(
    () => load({ BEDROCK_MODEL_ID: "nope-model-1" }),
    2,
    "BEDROCK_MODEL_ID",
  );
  assert.ok(error.message.includes(SOURCE));
});

test("bad input: malformed region exits 2 (S7)", () => {
  failsWith(() => load({ AWS_REGION: "not-a-region" }), 2, "AWS_REGION");
});

test("bad input: malformed guardrail id exits 2", () => {
  failsWith(() => load({ GUARDRAIL_ID: "has space!" }), 2, "GUARDRAIL_ID");
});

test("bad input: non-numeric guardrail version exits 2", () => {
  failsWith(() => load({ GUARDRAIL_VERSION: "v1" }), 2, "GUARDRAIL_VERSION");
});

test("overrides: DRAFT version passes config validation (chat pins later)", () => {
  const config = load_config(
    { GUARDRAIL_VERSION: "DRAFT" },
    EMPTY_ALLOWLIST,
    SOURCE,
  );
  assert.equal(config.guardrailVersion, "DRAFT");
});

test("overrides: denied topics pass through verbatim", () => {
  const config = load_config(
    { GUARDRAIL_DENIED_TOPICS: "Financial advice" },
    EMPTY_ALLOWLIST,
    SOURCE,
  );
  assert.equal(config.guardrailDeniedTopics, "Financial advice");
});

test("bad input: unknown PII action exits 2", () => {
  failsWith(
    () => load({ GUARDRAIL_PII_ACTION: "redact" }),
    2,
    "GUARDRAIL_PII_ACTION",
  );
});

test("overrides: mask and block PII actions both validate", () => {
  assert.equal(
    load_config({ GUARDRAIL_PII_ACTION: "mask" }, EMPTY_ALLOWLIST, SOURCE)
      .guardrailPiiAction,
    "mask",
  );
  assert.equal(
    load_config({ GUARDRAIL_PII_ACTION: "block" }, EMPTY_ALLOWLIST, SOURCE)
      .guardrailPiiAction,
    "block",
  );
});

test("bad input: unknown content threshold exits 2", () => {
  failsWith(
    () => load({ GUARDRAIL_CONTENT_THRESHOLD: "extreme" }),
    2,
    "GUARDRAIL_CONTENT_THRESHOLD",
  );
});

for (const threshold of ["none", "low", "medium", "high"]) {
  test(`overrides: content threshold ${threshold} validates`, () => {
    const config = load_config(
      { GUARDRAIL_CONTENT_THRESHOLD: threshold },
      EMPTY_ALLOWLIST,
      SOURCE,
    );
    assert.equal(config.guardrailContentThreshold, threshold);
  });
}

test("bad input: non-integer and non-positive turn caps exit 2 (S7)", () => {
  failsWith(() => load({ MAX_TURNS: "abc" }), 2, "MAX_TURNS");
  failsWith(() => load({ MAX_TURNS: "0" }), 2, "MAX_TURNS");
  failsWith(() => load({ MAX_TURNS: "-2" }), 2, "MAX_TURNS");
});

test("overrides: explicit turn cap validates", () => {
  assert.equal(
    load_config({ MAX_TURNS: "5" }, EMPTY_ALLOWLIST, SOURCE).maxTurns,
    5,
  );
});

test("bad input: non-integer and non-positive token caps exit 2 (S7)", () => {
  failsWith(() => load({ MAX_TOKENS: "abc" }), 2, "MAX_TOKENS");
  failsWith(() => load({ MAX_TOKENS: "0" }), 2, "MAX_TOKENS");
});

test("bad input: non-positive and malformed budget amounts exit 2", () => {
  failsWith(() => load({ BUDGET_AMOUNT: "0" }), 2, "BUDGET_AMOUNT");
  failsWith(() => load({ BUDGET_AMOUNT: "-1" }), 2, "BUDGET_AMOUNT");
  failsWith(() => load({ BUDGET_AMOUNT: "abc" }), 2, "BUDGET_AMOUNT");
});

test("overrides: decimal budget amount validates", () => {
  assert.equal(
    load_config({ BUDGET_AMOUNT: "10.50" }, EMPTY_ALLOWLIST, SOURCE)
      .budgetAmount,
    "10.50",
  );
});

test("bad input: malformed budget currency exits 2", () => {
  failsWith(() => load({ BUDGET_CURRENCY: "usd" }), 2, "BUDGET_CURRENCY");
  failsWith(() => load({ BUDGET_CURRENCY: "US" }), 2, "BUDGET_CURRENCY");
  failsWith(() => load({ BUDGET_CURRENCY: "USDD" }), 2, "BUDGET_CURRENCY");
});

test("exit codes: every load_config failure maps to exit 2", () => {
  for (const env of [
    { AWS_REGION: "bad" },
    { BEDROCK_MODEL_ID: "nope" },
    { GUARDRAIL_ID: "!!" },
    { GUARDRAIL_VERSION: "x" },
    { GUARDRAIL_PII_ACTION: "x" },
    { GUARDRAIL_CONTENT_THRESHOLD: "x" },
    { MAX_TURNS: "0" },
    { MAX_TOKENS: "0" },
    { BUDGET_AMOUNT: "0" },
    { BUDGET_CURRENCY: "x" },
  ]) {
    try {
      load(env);
      assert.fail(`expected failure for ${JSON.stringify(env)}`);
    } catch (error) {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 2);
    }
  }
});
