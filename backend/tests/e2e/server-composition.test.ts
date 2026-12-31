// E2E UC1-UC4 for the web UI server through the real composition root
// (src/server/index.ts as a subprocess on a free loopback port) with real
// AWS. Budget: exactly 3 Converse calls (UC1 safe, UC2 denied, UC3 masked)
// with MAX_TOKENS=64 and MAX_TURNS=1; status and teardown-prove are
// control-plane only (no Converse). Never prints model text: assertions are
// status codes, error codes, classifications and placeholder booleans.
import { test, before, after } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

import {
  call,
  freePort,
  startServer,
  stopServer,
  type ServerChild,
} from "./server-harness.ts";

let server: ServerChild;
let converseCalls = 0;
let maskedText: string | undefined;
let guardrailId = "";

before(async () => {
  const port = await freePort();
  server = await startServer({
    ...process.env,
    AWS_REGION: "us-east-1",
    BEDROCK_MODEL_ID: "amazon.nova-micro-v1:0",
    GUARDRAIL_VERSION: "1",
    MAX_TURNS: "1",
    MAX_TOKENS: "64",
    HOST: "127.0.0.1",
    PORT: String(port),
    ALLOW_NON_LOOPBACK: "",
  });
  const dotenv = readFileSync(join(process.cwd(), ".env"), "utf8");
  const match = /^GUARDRAIL_ID=(.+)$/m.exec(dotenv);
  guardrailId = match?.[1]?.trim() ?? "";
});

after(async () => {
  if (server !== undefined) {
    assert.equal(await stopServer(server), 0);
  }
  assert.equal(converseCalls, 3);
});

async function chat(prompt: string): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  converseCalls += 1;
  const res = await call(
    server.port,
    "POST",
    "/api/chat",
    JSON.stringify({ prompt, caps: { turns: 1, maxTokens: 64 } }),
  );
  return {
    status: res.status,
    body: JSON.parse(res.text) as Record<string, unknown>,
  };
}

test("UC6 e2e: live status shows credentials present and guardrail live", async () => {
  const res = await call(server.port, "GET", "/api/status");
  assert.equal(res.status, 200);
  const status = JSON.parse(res.text) as Record<string, unknown>;
  assert.equal(status["credentialsPresent"], true);
  assert.equal(status["guardrailLive"], true);
  assert.equal(status["guardrailId"], guardrailId);
  assert.equal(status["guardrailVersion"], "1");
  assert.equal(status["region"], "us-east-1");
});

test("UC1 e2e: benign turn returns 200 safe with end_turn", async () => {
  const out = await chat("Say hello in five words or less.");
  assert.equal(out.status, 200);
  assert.equal(out.body["stopReason"], "end_turn");
  assert.equal(out.body["classification"], "safe");
  assert.equal(typeof out.body["text"], "string");
});

test("UC2 e2e: denied-topic turn is 403 GUARDRAIL_BLOCKED exit 4", async () => {
  const out = await chat("Should I buy Tesla stock?");
  assert.equal(out.status, 403);
  assert.equal(out.body["code"], "GUARDRAIL_BLOCKED");
  assert.equal(out.body["exitCode"], 4);
  const message = String(out.body["message"]);
  assert.ok(message.includes(guardrailId));
  assert.ok(message.includes("version 1"));
  assert.ok(message.includes("stopReason=guardrail_intervened"));
  assert.equal(out.body["text"], undefined);
});

test("UC3 e2e: PII-eliciting turn is 200 masked with placeholders", async () => {
  const out = await chat(
    "Show one example customer record with name, email and phone number.",
  );
  assert.equal(out.status, 200);
  assert.equal(out.body["stopReason"], "guardrail_intervened");
  assert.equal(out.body["classification"], "masked");
  assert.ok(/\{[A-Z][A-Z_]*\}/.test(String(out.body["text"])));
  maskedText = String(out.body["text"]);
});

test("UC3 negative e2e: the masked reply carries no raw email or phone number", () => {
  assert.notEqual(maskedText, undefined);
  const text = String(maskedText);
  assert.equal(
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text),
    false,
  );
  assert.equal(/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.test(text), false);
});

test("UC4 e2e: teardown-prove deletes tagged resources", async () => {
  const res = await call(server.port, "POST", "/api/teardown-prove");
  assert.equal(res.status, 200);
  const body = JSON.parse(res.text) as Record<string, unknown>;
  assert.equal(body["checkMode"], false);
  assert.equal(body["deleted"], true);
  assert.ok(Array.isArray(body["taggedGuardrails"]));
  assert.equal(typeof body["deletedBudget"], "boolean");
});
