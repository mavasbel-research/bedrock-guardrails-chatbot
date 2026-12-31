// Live UC5 (server): over-cap prompts rejected with exit-2 parity (400 naming
// MAX_TOKENS / MAX_TURNS) through the real HTTP server before any model call.
// Zero Converse calls in this file by construction: both rejections throw in
// cap validation (src/server/app.ts handleChat before chat.converse), so no
// spend occurs. Server caps mirror the use-case doc: MAX_TOKENS=512,
// MAX_TURNS=3. Assertions are status/exitCode/key booleans only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";

import { createBedrockChatAdapter } from "@/adapters/bedrock_chat";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import type { ResolvedConfig } from "@/core/ports";
import { createHandler } from "@/server/app";
import { EnvConfigAdapter } from "@/adapters/env_config";

function liveConfig(): ResolvedConfig {
  return {
    awsRegion: "us-east-1",
    bedrockModelId: "amazon.nova-micro-v1:0",
    guardrailId: new EnvConfigAdapter().load().guardrailId,
    guardrailVersion: new EnvConfigAdapter().load().guardrailVersion,
    guardrailDeniedTopics: "",
    guardrailPiiAction: "mask",
    guardrailContentThreshold: "",
    maxTurns: 3,
    maxTokens: 512,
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

test("UC5 live via server: over-token prompt rejected, names MAX_TOKENS", async () => {
  // ceil(3000/4) = ~750 estimated tokens > server cap 512.
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "x".repeat(3000) }),
  });
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(res.status, 400);
  assert.equal(body["code"], "BAD_INPUT");
  assert.equal(body["exitCode"], 2);
  assert.equal(body["key"], "MAX_TOKENS");
  console.log(
    `live-server-caps tokens: status=${res.status} exitCode=${String(body["exitCode"])} key=${String(body["key"])}`,
  );
});

test("UC5 live via server: 4-turn request rejected, names MAX_TURNS", async () => {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Hello", caps: { turns: 4 } }),
  });
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(res.status, 400);
  assert.equal(body["code"], "BAD_INPUT");
  assert.equal(body["exitCode"], 2);
  assert.equal(body["key"], "MAX_TURNS");
  console.log(
    `live-server-caps turns: status=${res.status} exitCode=${String(body["exitCode"])} key=${String(body["key"])}`,
  );
});
