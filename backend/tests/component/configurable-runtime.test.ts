// Component F2/UC2: configurable runtime through ConfigPort fakes.
// S5 defaults with warning, S6 region/model override against the committed
// allowlist snapshot, S7 bad config fails fast naming the exact key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

import { checkCaps } from "@/core/caps";
import { DEFAULTS } from "@/core/config";
import { EnvConfigAdapter } from "@/adapters/env_config";
import { CliError } from "@/core/ports";
import {
  assertExit,
  fakeChat,
  fakeConfig,
  makeConfig,
  runGuardedTurn,
} from "./fakes.ts";

const ALLOWLIST_PATH = join(process.cwd(), "config", "model-allowlist.json");
const MISSING_DOTENV = join(process.cwd(), ".env.component-missing");

function loader(env: NodeJS.ProcessEnv, warnings: string[]): EnvConfigAdapter {
  return new EnvConfigAdapter({
    env,
    dotenvPath: MISSING_DOTENV,
    allowlistPaths: [ALLOWLIST_PATH],
    warn: (message: string) => {
      warnings.push(message);
    },
  });
}

test("S5: missing .env falls back to defaults with a warning", () => {
  const warnings: string[] = [];
  const config = loader({}, warnings).load();
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes("no .env file"));
  assert.equal(config.awsRegion, DEFAULTS.awsRegion);
  assert.equal(config.bedrockModelId, DEFAULTS.bedrockModelId);
  assert.equal(config.maxTurns, DEFAULTS.maxTurns);
  assert.equal(config.maxTokens, DEFAULTS.maxTokens);
  assert.equal(config.budgetName, DEFAULTS.budgetName);
  assert.equal(config.budgetAmount, DEFAULTS.budgetAmount);
  assert.equal(config.budgetCurrency, DEFAULTS.budgetCurrency);
});

test("S5: process env overrides file values without a warning", () => {
  const warnings: string[] = [];
  const adapter = new EnvConfigAdapter({
    env: { AWS_REGION: "eu-west-1" },
    dotenvPath: ALLOWLIST_PATH,
    allowlistPaths: [ALLOWLIST_PATH],
    warn: (message: string) => {
      warnings.push(message);
    },
  });
  const config = adapter.load();
  assert.equal(warnings.length, 0);
  assert.equal(config.awsRegion, "eu-west-1");
});

test("S6: valid region and approved model resolve from env", () => {
  const warnings: string[] = [];
  const config = loader(
    {
      AWS_REGION: "eu-west-1",
      BEDROCK_MODEL_ID: "amazon.nova-micro-v1:0",
    },
    warnings,
  ).load();
  assert.equal(config.awsRegion, "eu-west-1");
  assert.equal(config.bedrockModelId, "amazon.nova-micro-v1:0");
});

test("S6 negative: unknown model exits 2 naming the allowlist source", () => {
  const warnings: string[] = [];
  try {
    loader({ BEDROCK_MODEL_ID: "nope-model-1" }, warnings).load();
    assert.fail("expected an unknown-model failure");
  } catch (error) {
    assert.ok(error instanceof CliError);
    assert.equal(error.exitCode, 2);
    assert.equal(error.key, "BEDROCK_MODEL_ID");
    assert.ok(error.message.includes(ALLOWLIST_PATH));
  }
});

test("S7: bad region exits 2 naming AWS_REGION", () => {
  const warnings: string[] = [];
  try {
    loader({ AWS_REGION: "not-a-region" }, warnings).load();
    assert.fail("expected a bad-region failure");
  } catch (error) {
    assertExit(error, 2, "AWS_REGION");
  }
});

test("S7: zero turn cap exits 2 naming MAX_TURNS", () => {
  const warnings: string[] = [];
  try {
    loader({ MAX_TURNS: "0" }, warnings).load();
    assert.fail("expected a bad-cap failure");
  } catch (error) {
    assertExit(error, 2, "MAX_TURNS");
  }
});

test("S7: turns over the loaded cap exit 2 at chat time", () => {
  const config = makeConfig({ maxTurns: 3 });
  try {
    checkCaps("hello", 4, config);
    assert.fail("expected an over-cap failure");
  } catch (error) {
    assertExit(error, 2, "MAX_TURNS");
  }
});

test("S7: prompt over the loaded token cap exits 2 at chat time", () => {
  const config = makeConfig({ maxTokens: 8 });
  try {
    checkCaps("x".repeat(8 * 4 + 1), 1, config);
    assert.fail("expected an over-token failure");
  } catch (error) {
    assertExit(error, 2, "MAX_TOKENS");
  }
});

test("config port fake: canned config drives a guarded turn", async () => {
  const calls = { count: 0 };
  const config = fakeConfig(makeConfig()).load();
  const outcome = await runGuardedTurn(
    "hi",
    1,
    config,
    fakeChat(
      async () => ({
        text: "hello",
        stopReason: "end_turn",
        classification: "safe",
        tracePresent: false,
      }),
      calls,
    ),
  );
  assert.equal(outcome.code, 0);
  assert.equal(calls.count, 1);
});
