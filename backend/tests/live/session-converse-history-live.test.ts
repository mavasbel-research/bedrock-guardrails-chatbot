// Live: sessions follow-up history against real Bedrock Converse with the
// pinned experiment guardrail. Assertions are status/classification/count
// booleans only; response text and trace values are never logged.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createBedrockChatAdapter } from "@/adapters/bedrock_chat";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import { SqliteSessionAdapter } from "@/adapters/sqlite_sessions";
import type { ResolvedConfig } from "@/core/ports";
import { createHandler } from "@/server/app";
import { EnvConfigAdapter } from "@/adapters/env_config";

const SCRATCH = mkdtempSync(join(tmpdir(), "session-history-live-"));
const DB_PATH = join(SCRATCH, "sessions.db");
let server: http.Server;
let sessions: SqliteSessionAdapter;
let baseUrl = "";

function liveConfig(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return {
    awsRegion: "us-east-1",
    bedrockModelId: "amazon.nova-micro-v1:0",
    guardrailId: new EnvConfigAdapter().load().guardrailId,
    guardrailVersion: new EnvConfigAdapter().load().guardrailVersion,
    guardrailDeniedTopics: "",
    guardrailPiiAction: "mask",
    guardrailContentThreshold: "",
    maxTurns: 3,
    maxTokens: 96,
    budgetName: "bedrock-chatbot-monthly",
    budgetAmount: "10",
    budgetCurrency: "USD",
    sessionDbPath: DB_PATH,
    webDistDir: join(SCRATCH, "dist"),
    ...overrides,
  };
}

before(async () => {
  const config = liveConfig();
  sessions = new SqliteSessionAdapter(config.sessionDbPath);
  const handler = createHandler({
    config,
    chat: createBedrockChatAdapter(),
    guardrails: createBedrockGuardrailAdapter({ region: config.awsRegion }),
    sessions,
    credentialsPresent: true,
  });
  server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  baseUrl = `http://127.0.0.1:${(address as { port: number }).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  sessions.close();
  rmSync(SCRATCH, { recursive: true, force: true });
});

async function post(
  path: string,
  prompt: string,
): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt }),
  });
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
  };
}

test("UC9 live: follow-up sends bounded history to real Converse", async () => {
  const first = await post("/api/sessions", "My name is Ada. Remember it.");
  assert.equal(first.status, 201);
  const created = first.body["session"] as Record<string, unknown>;
  const id = String(created["id"]);
  const second = await post(
    `/api/sessions/${id}/messages`,
    "What name did I give you?",
  );
  assert.equal(second.status, 201);
  const updated = second.body["session"] as Record<string, unknown>;
  assert.equal(updated["turnCount"], 2);
  const turns = updated["turns"] as Array<Record<string, unknown>>;
  assert.equal(turns.length, 2);
  console.log(
    `live-session-history UC9: status=${second.status} turnCount=${String(updated["turnCount"])}`,
  );
});

test("UC9 negative live: dependency denial is 502 exit 3, no turn appended", async () => {
  const badConfig = liveConfig({
    bedrockModelId: "amazon.nonexistent-model-v9:0",
  });
  const badSessions = new SqliteSessionAdapter(join(SCRATCH, "bad.db"));
  const badServer = http.createServer(
    createHandler({
      config: badConfig,
      chat: createBedrockChatAdapter(),
      guardrails: createBedrockGuardrailAdapter({
        region: badConfig.awsRegion,
      }),
      sessions: badSessions,
      credentialsPresent: true,
    }),
  );
  await new Promise<void>((resolve) => {
    badServer.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = badServer.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${address.port}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "Hello" }),
    });
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 502);
    assert.equal(body["code"], "DEPENDENCY_ERROR");
    assert.equal(body["exitCode"], 3);
    const listed = await badSessions.list();
    assert.equal(listed.length, 0);
    console.log(
      `live-session-history negative UC9: status=${res.status} exitCode=${String(body["exitCode"])} sessions=${listed.length}`,
    );
  } finally {
    badSessions.close();
    await new Promise<void>((resolve) => badServer.close(() => resolve()));
  }
});
