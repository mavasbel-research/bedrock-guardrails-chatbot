// Live UC4 + status (server): GET /api/status and POST /api/teardown-prove
// through the real HTTP server with real Bedrock adapters. Zero Converse
// calls in this file (status probe + prove are control-plane list reads only).
// The prove call asserts checkMode:true and deleted:false (check-mode, never
// deletes). Assertions are booleans/status codes only; ARNs stay in memory
// except for a boolean shape check, and nothing credential-like is logged.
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

test("status live via server: credentials present, guardrail live", async () => {
  const res = await fetch(`${baseUrl}/api/status`);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(res.status, 200);
  assert.equal(body["credentialsPresent"], true);
  assert.equal(body["guardrailLive"], true);
  assert.equal(body["guardrailId"], new EnvConfigAdapter().load().guardrailId);
  assert.equal(body["guardrailVersion"], "1");
  assert.equal(body["region"], "us-east-1");
  console.log(
    `live-server-status: status=${res.status} credentialsPresent=${String(body["credentialsPresent"])} guardrailLive=${String(body["guardrailLive"])}`,
  );
});

test("UC4 live via server: teardown-prove is check-mode, deleted:false", async () => {
  const res = await fetch(`${baseUrl}/api/teardown-prove`, { method: "POST" });
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(res.status, 200);
  assert.equal(body["checkMode"], true);
  assert.equal(body["deleted"], false);
  const tagged = body["taggedGuardrails"];
  assert.ok(Array.isArray(tagged));
  for (const guardrail of tagged) {
    const entry = guardrail as { id?: unknown; arn?: unknown };
    assert.equal(typeof entry.id === "string" && entry.id.length > 0, true);
    assert.equal(
      typeof entry.arn === "string" &&
        (entry.arn as string).includes(entry.id as string),
      true,
    );
  }
  console.log(
    `live-server-teardown-prove: status=${res.status} checkMode=${String(body["checkMode"])} deleted=${String(body["deleted"])} taggedCount=${tagged.length}`,
  );
});
