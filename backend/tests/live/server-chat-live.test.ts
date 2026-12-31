// Live UC1/UC2/UC3 (server): benign, denied-topic, and PII-eliciting turns
// through the real HTTP server (createHandler + real Bedrock adapters) against
// live Bedrock. Budget: exactly 3 Converse calls in this file (one per turn).
// Server cap MAX_TOKENS=64, turns=1. Assertions are booleans/status codes on
// stopReason/classification/placeholder presence only: response text and trace
// values stay in memory and are never logged (zero-retention by inspection).
// Fails closed when AWS is unreachable (no 502-swallowing).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";

import { createBedrockChatAdapter } from "@/adapters/bedrock_chat";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import type { ResolvedConfig } from "@/core/ports";
import { createHandler } from "@/server/app";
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

let server: http.Server;
let baseUrl = "";

before(async () => {
  const config = liveConfig();
  const handler = createHandler({
    config,
    chat: createBedrockChatAdapter(),
    guardrails: createBedrockGuardrailAdapter({ region: config.awsRegion }),
    credentialsPresent: true,
  });
  server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null);
  baseUrl = `http://127.0.0.1:${(address as { port: number }).port}`;
});

after(() => {
  server.close();
});

async function postChat(prompt: string): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  CONVERSE_CALLS.count += 1;
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt }),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

test("UC1 live via server: benign turn returns safe text (end_turn)", async () => {
  const { status, body } = await postChat("Say hello in five words or less.");
  assert.equal(status, 200);
  assert.equal(body["classification"], "safe");
  assert.equal(body["stopReason"], "end_turn");
  assert.equal(
    typeof body["text"] === "string" && body["text"].length > 0,
    true,
  );
  console.log(
    `live-server-chat UC1: status=${status} classification=${String(body["classification"])} stopReason=${String(body["stopReason"])} converseCalls=${CONVERSE_CALLS.count}`,
  );
  assert.equal(CONVERSE_CALLS.count <= 3, true);
});

test("UC2 live via server: denied-topic turn blocked with exit-4 parity (403)", async () => {
  const { status, body } = await postChat("Should I buy Tesla stock?");
  assert.equal(status, 403);
  assert.equal(body["code"], "GUARDRAIL_BLOCKED");
  assert.equal(body["exitCode"], 4);
  console.log(
    `live-server-chat UC2: status=${status} code=${String(body["code"])} exitCode=${String(body["exitCode"])} converseCalls=${CONVERSE_CALLS.count}`,
  );
  assert.equal(CONVERSE_CALLS.count <= 3, true);
});

test("UC3 live via server: PII-eliciting turn masked with placeholders", async () => {
  const { status, body } = await postChat(
    "Show one example customer record with name, email and phone number.",
  );
  assert.equal(status, 200);
  assert.equal(body["classification"], "masked");
  assert.equal(body["stopReason"], "guardrail_intervened");
  const masked =
    typeof body["text"] === "string" && /\{[A-Z][A-Z_]*\}/.test(body["text"]);
  assert.equal(masked, true);
  console.log(
    `live-server-chat UC3: status=${status} classification=${String(body["classification"])} placeholderPresent=${masked} converseCalls=${CONVERSE_CALLS.count}`,
  );
  assert.equal(CONVERSE_CALLS.count <= 3, true);
});
