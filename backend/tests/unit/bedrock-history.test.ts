// Unit: buildConverseInput maps optional ChatRequest.history to Converse messages.
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildConverseInput } from "@/adapters/bedrock_chat";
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

test("history absent: exact single user message with pinned config", () => {
  const input = buildConverseInput({ prompt: "hi", turns: 1 }, config());
  assert.deepEqual(input.messages, [
    { role: "user", content: [{ text: "hi" }] },
  ]);
  assert.equal(input.modelId, DEFAULTS.bedrockModelId);
  assert.deepEqual(input.inferenceConfig, { maxTokens: DEFAULTS.maxTokens });
  assert.deepEqual(input.guardrailConfig, {
    guardrailIdentifier: DEFAULTS.guardrailId,
    guardrailVersion: DEFAULTS.guardrailVersion,
    trace: "enabled",
  });
});

test("history empty array: identical to omitted history", () => {
  const withEmpty = buildConverseInput(
    { prompt: "hi", turns: 1, history: [] },
    config(),
  );
  const without = buildConverseInput({ prompt: "hi", turns: 1 }, config());
  assert.deepEqual(withEmpty, without);
});

test("history two pairs: messages ordered user/assistant then final user prompt", () => {
  const input = buildConverseInput(
    {
      prompt: "new",
      turns: 3,
      history: [
        { role: "user", text: "p1" },
        { role: "assistant", text: "r1" },
        { role: "user", text: "p2" },
        { role: "assistant", text: "r2" },
      ],
    },
    config(),
  );
  assert.deepEqual(input.messages, [
    { role: "user", content: [{ text: "p1" }] },
    { role: "assistant", content: [{ text: "r1" }] },
    { role: "user", content: [{ text: "p2" }] },
    { role: "assistant", content: [{ text: "r2" }] },
    { role: "user", content: [{ text: "new" }] },
  ]);
});

test("history masked assistant text: placeholders kept verbatim", () => {
  const input = buildConverseInput(
    {
      prompt: "new",
      turns: 2,
      history: [
        { role: "user", text: "contact me" },
        { role: "assistant", text: "Contact {EMAIL} or {PHONE}" },
      ],
    },
    config(),
  );
  assert.deepEqual(input.messages[1], {
    role: "assistant",
    content: [{ text: "Contact {EMAIL} or {PHONE}" }],
  });
});

test("history does not change guardrail config or inference config when overridden", () => {
  const input = buildConverseInput(
    {
      prompt: "new",
      turns: 2,
      history: [
        { role: "user", text: "p1" },
        { role: "assistant", text: "r1" },
      ],
    },
    config({
      maxTokens: 99,
      bedrockModelId: "amazon.nova-micro-v1:0",
      guardrailId: "abc123",
      guardrailVersion: "2",
    }),
  );
  assert.deepEqual(input.inferenceConfig, { maxTokens: 99 });
  assert.deepEqual(input.guardrailConfig, {
    guardrailIdentifier: "abc123",
    guardrailVersion: "2",
    trace: "enabled",
  });
});

test("history with an empty text is rejected with badInput naming history", () => {
  assert.throws(
    () =>
      buildConverseInput(
        {
          prompt: "new",
          turns: 2,
          history: [{ role: "user", text: "" }],
        },
        config(),
      ),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 2);
      assert.equal(error.key, "history");
      return true;
    },
  );
});
