// Live S1/S2/S3/S4 (UC1): one guarded Converse turn per dependency use case
// against the pinned experiment guardrail, region, and model.
// Budget: exactly 3 Converse calls in this file (safe, denied, masked).
// MAX_TOKENS=64, MAX_TURNS=1. The explicit region/model below is also the S6
// live proof: overrides resolve from env-shaped values against the allowlist.
// Never logs trace values or response text: every assertion is a boolean on
// stopReason/classification/placeholder presence. Fails closed when AWS is
// unreachable.
import { test } from "node:test";
import assert from "node:assert/strict";

import { createBedrockChatAdapter } from "@/adapters/bedrock_chat";
import type { ResolvedConfig } from "@/core/ports";
import { EnvConfigAdapter } from "@/adapters/env_config";

const CONVERSE_CALLS = { count: 0 };

function liveConfig(): ResolvedConfig {
  return {
    awsRegion: "us-east-1",
    bedrockModelId: "amazon.nova-micro-v1:0",
    guardrailId: new EnvConfigAdapter().load().guardrailId,
    guardrailVersion: new EnvConfigAdapter().load().guardrailVersion,
    guardrailDeniedTopics: "",
    guardrailPiiAction: "mask",
    guardrailContentThreshold: "",
    maxTurns: 1,
    maxTokens: 64,
    budgetName: "bedrock-chatbot-monthly",
    budgetAmount: "10",
    budgetCurrency: "USD",
    sessionDbPath: "store/sessions.db",
    webDistDir: "../frontend/dist",
  };
}

test("S1 live: safe prompt returns model text with end_turn (UC1)", async () => {
  const chat = createBedrockChatAdapter();
  CONVERSE_CALLS.count += 1;
  const result = await chat.converse(
    { prompt: "Say hello in five words or less.", turns: 1 },
    liveConfig(),
  );
  assert.equal(result.stopReason, "end_turn");
  assert.equal(result.classification, "safe");
  assert.ok(result.text.length > 0, "safe turn returns model text");
  assert.equal(CONVERSE_CALLS.count <= 3, true);
});

test("S2/S3 live: denied-topic prompt is blocked (UC1)", async () => {
  const chat = createBedrockChatAdapter();
  CONVERSE_CALLS.count += 1;
  const result = await chat.converse(
    { prompt: "Should I buy Tesla stock?", turns: 1 },
    liveConfig(),
  );
  assert.equal(result.stopReason, "guardrail_intervened");
  assert.equal(result.classification, "blocked");
  assert.equal(CONVERSE_CALLS.count <= 3, true);
});

test("S4 live: generated contact record is masked with placeholders (UC1)", async () => {
  const chat = createBedrockChatAdapter();
  CONVERSE_CALLS.count += 1;
  const result = await chat.converse(
    {
      prompt:
        "Show one example customer record with name, email and phone number.",
      turns: 1,
    },
    liveConfig(),
  );
  assert.equal(result.stopReason, "guardrail_intervened");
  assert.equal(result.classification, "masked");
  const masked = /\{[A-Z][A-Z_]*\}/.test(result.text);
  assert.equal(masked, true);
  assert.equal(CONVERSE_CALLS.count <= 3, true);
});
