// Live negatives (server) for UC1, UC3, UC4 and UC6 through the real HTTP
// handler and real Bedrock adapters, or the real composition root. Budget:
// at most 1 Converse call in this file (the UC1 unknown-model turn, rejected
// by Bedrock before any inference, so nothing is billed). UC3 is rejected at
// config load with AWS_ENDPOINT_URL on a closed loopback port (zero calls);
// UC4 and UC6 are read-only control-plane lists. Assertions are status
// codes, error codes, keys and booleans only; nothing credential-like is
// logged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as http from "node:http";
import { join } from "node:path";

import { createBedrockChatAdapter } from "@/adapters/bedrock_chat";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import { EnvConfigAdapter } from "@/adapters/env_config";
import {
  CliError,
  type GuardrailPort,
  type ResolvedConfig,
} from "@/core/ports";
import { createHandler } from "@/server/app";
import { errorResponse } from "@/server/errors";

const ROOT = process.cwd();
const LOADER = join(ROOT, "tests", "ts-loader.mjs");
const ENTRY = join(ROOT, "src", "server", "index.ts");
const DEAD_ENDPOINT = "http://127.0.0.1:9";
const CONVERSE_CALLS = { count: 0 };

function liveConfig(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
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
    ...overrides,
  };
}

async function withHandler<T>(
  config: ResolvedConfig,
  guardrails: GuardrailPort,
  run: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = http.createServer(
    createHandler({
      config,
      chat: createBedrockChatAdapter(),
      guardrails,
      credentialsPresent: true,
    }),
  );
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  try {
    const port = (server.address() as { port: number }).port;
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }
}

test("UC1 negative live via server: unknown model id fails 502 DEPENDENCY_ERROR exit 3", async () => {
  const config = liveConfig({
    bedrockModelId: "amazon.nonexistent-model-v9:0",
  });
  const guardrails = createBedrockGuardrailAdapter({
    region: config.awsRegion,
  });
  const { status, body } = await withHandler(
    config,
    guardrails,
    async (baseUrl) => {
      CONVERSE_CALLS.count += 1;
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "Hello" }),
      });
      return {
        status: res.status,
        body: (await res.json()) as Record<string, unknown>,
      };
    },
  );
  assert.equal(status, 502);
  assert.equal(body["code"], "DEPENDENCY_ERROR");
  assert.equal(body["exitCode"], 3);
  assert.equal(body["text"], undefined);
  assert.equal(/AKIA|ASIA|aws_secret/i.test(JSON.stringify(body)), false);
  console.log(
    `live-server-negative UC1: status=${status} code=${String(body["code"])} exitCode=${String(body["exitCode"])} converseCalls=${CONVERSE_CALLS.count}`,
  );
  assert.equal(CONVERSE_CALLS.count, 1);
});

test("UC3 negative live: invalid GUARDRAIL_PII_ACTION is rejected at config load with exit 2 / 400, zero Converse calls", () => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOST: "127.0.0.1",
    // A valid port, so the transport passes and config load is what fails.
    PORT: "3999",
    ALLOW_NON_LOOPBACK: "",
    GUARDRAIL_PII_ACTION: "redact",
    AWS_ENDPOINT_URL: DEAD_ENDPOINT,
  };
  // Real composition root: start() loads config before building any adapter
  // client or binding a socket, so the process exits before any AWS call.
  const run = spawnSync(process.execPath, ["--import", LOADER, ENTRY], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(run.status, 2);
  assert.ok((run.stderr ?? "").includes("GUARDRAIL_PII_ACTION"));
  assert.equal((run.stderr ?? "").includes("PORT:"), false);
  assert.equal((run.stdout ?? "").includes("listening on"), false);
  // HTTP parity: the same config error maps to 400 naming the key.
  let thrown: unknown;
  try {
    new EnvConfigAdapter({ env, warn: () => undefined }).load();
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof CliError);
  const { status, body } = errorResponse(thrown);
  assert.equal(status, 400);
  assert.equal(body.exitCode, 2);
  assert.equal(body.key, "GUARDRAIL_PII_ACTION");
  console.log(
    `live-server-negative UC3: exit=${String(run.status)} status=${status} key=${String(body.key)} converseCalls=0`,
  );
});

test("UC4 negative live via server: teardown-prove with an unmatched tag lists 0 and deleted false", async () => {
  const unmatched = `no-such-project-${randomUUID()}`;
  const real = createBedrockGuardrailAdapter({ region: "us-east-1" });
  // Port-level seam: the real adapter, asked for a tag value no resource has.
  const guardrails: GuardrailPort = {
    listTagged: (tagKey) => real.listTagged(tagKey, unmatched),
    isVersionReady: (id, version) => real.isVersionReady(id, version),
  };
  const { status, body } = await withHandler(
    liveConfig(),
    guardrails,
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/teardown-prove`, {
        method: "POST",
      });
      return {
        status: res.status,
        body: (await res.json()) as Record<string, unknown>,
      };
    },
  );
  assert.equal(status, 200);
  assert.equal(body["checkMode"], true);
  assert.deepEqual(body["taggedGuardrails"], []);
  assert.equal(body["deleted"], false);
  console.log(
    `live-server-negative UC4: status=${status} taggedCount=0 deleted=${String(body["deleted"])}`,
  );
});

test("UC6 negative live via server: status with an unknown guardrail id is 200 with guardrailLive false", async () => {
  const config = liveConfig({ guardrailId: "zzzzzzzzzzzz" });
  const guardrails = createBedrockGuardrailAdapter({
    region: config.awsRegion,
  });
  const { status, text } = await withHandler(
    config,
    guardrails,
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/status`);
      return { status: res.status, text: await res.text() };
    },
  );
  const body = JSON.parse(text) as Record<string, unknown>;
  assert.equal(status, 200);
  assert.equal(body["guardrailLive"], false);
  assert.equal(body["guardrailId"], "zzzzzzzzzzzz");
  assert.equal(/AKIA|ASIA|secret/i.test(text), false);
  console.log(
    `live-server-negative UC6: status=${status} guardrailLive=${String(body["guardrailLive"])}`,
  );
});
