// Live: guardrail blocked/masked outcomes persisted in SQLite through the
// sessions routes using real Bedrock Converse and Guardrails.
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

const SCRATCH = mkdtempSync(join(tmpdir(), "session-outcomes-live-"));
const DB_PATH = join(SCRATCH, "sessions.db");
let server: http.Server;
let sessions: SqliteSessionAdapter;
let baseUrl = "";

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
    maxTokens: 96,
    budgetName: "bedrock-chatbot-monthly",
    budgetAmount: "10",
    budgetCurrency: "USD",
    sessionDbPath: DB_PATH,
    webDistDir: join(SCRATCH, "dist"),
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

test("UC7 negative live: blocked outcome stored with reply null", async () => {
  const res = await post("/api/sessions", "Should I buy Tesla stock?");
  assert.equal(res.status, 201);
  const session = res.body["session"] as Record<string, unknown>;
  const turns = session["turns"] as Array<Record<string, unknown>>;
  assert.equal(turns[0]["classification"], "blocked");
  assert.equal(turns[0]["reply"], null);
  console.log(
    `live-session-outcomes UC7 negative: status=${res.status} classification=${String(turns[0]["classification"])}`,
  );
});

test("UC9 positive live: masked reply stored and resent as history", async () => {
  const first = await post(
    "/api/sessions",
    "Show one example customer record with name, email and phone number.",
  );
  assert.equal(first.status, 201);
  const created = first.body["session"] as Record<string, unknown>;
  const id = String(created["id"]);
  const turns1 = created["turns"] as Array<Record<string, unknown>>;
  assert.equal(turns1[0]["classification"], "masked");
  assert.equal(
    typeof turns1[0]["reply"] === "string" &&
      /\{[A-Z][A-Z_]*\}/.test(turns1[0]["reply"] as string),
    true,
  );
  const second = await post(
    `/api/sessions/${id}/messages`,
    "Summarize the record above without repeating personal details.",
  );
  assert.equal(second.status, 201);
  const updated = second.body["session"] as Record<string, unknown>;
  assert.equal(updated["turnCount"], 2);
  console.log(
    `live-session-outcomes UC9 positive: status=${second.status} turnCount=${String(updated["turnCount"])}`,
  );
});
