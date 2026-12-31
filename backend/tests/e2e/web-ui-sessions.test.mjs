// Offline browser-contract e2e: the real server composition serves the built
// React/Vite front (`frontend/dist`) and the sessions API with real SQLite and a
// test-only ChatPort fake seam. Zero AWS calls.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { SqliteSessionAdapter } from "../../src/adapters/sqlite_sessions.ts";
import { createHandler } from "../../src/server/app.ts";

const DIST_DIR = resolve(process.cwd(), "../frontend/dist");
const SCRATCH = mkdtempSync(join(tmpdir(), "web-ui-sessions-e2e-"));
const DB_PATH = join(SCRATCH, "sessions.db");
const ids = [
  "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
];
let replyIndex = 0;
const replies = [
  {
    text: "safe reply",
    stopReason: "end_turn",
    classification: "safe",
    tracePresent: false,
  },
  {
    text: "contact {EMAIL}",
    stopReason: "guardrail_intervened",
    classification: "masked",
    tracePresent: false,
  },
  {
    text: "",
    stopReason: "guardrail_intervened",
    classification: "blocked",
    tracePresent: false,
  },
];
let server;
let base = "";
let sessions;

before(async () => {
  sessions = new SqliteSessionAdapter(DB_PATH, {
    now: () => "2026-12-20T20:30:00.000Z",
    newId: () => ids.shift() ?? "ffffffff-ffff-4fff-8fff-ffffffffffff",
  });
  const config = {
    awsRegion: "us-east-1",
    bedrockModelId: "amazon.nova-micro-v1:0",
    guardrailId: "95xday5c95ho",
    guardrailVersion: "1",
    guardrailDeniedTopics: "InvestmentAdvice",
    guardrailPiiAction: "mask",
    guardrailContentThreshold: "HIGH",
    maxTurns: 3,
    maxTokens: 512,
    budgetName: "b",
    budgetAmount: 10,
    budgetCurrency: "USD",
    sessionDbPath: DB_PATH,
    webDistDir: DIST_DIR,
  };
  const chat = {
    async converse() {
      return replies[replyIndex++ % replies.length];
    },
  };
  server = createServer(
    createHandler({
      config,
      chat,
      guardrails: {
        listTagged: async () => [],
        isVersionReady: async () => true,
      },
      sessions,
      credentialsPresent: false,
    }),
  );
  await new Promise((resolveListen) =>
    server.listen(0, "127.0.0.1", resolveListen),
  );
  const address = server.address();
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolveClose) => server.close(() => resolveClose()));
  sessions.close();
  rmSync(SCRATCH, { recursive: true, force: true });
});

test("built front is served with its hashed assets and session UI strings", async () => {
  const index = await fetch(`${base}/`);
  assert.equal(index.status, 200);
  const html = await index.text();
  assert.ok(html.includes('<div id="root">'));
  const asset = html.match(/src="(\/assets\/[^"]+\.js)"/);
  assert.ok(asset, "built index references a hashed JS asset");
  const js = await fetch(`${base}${asset[1]}`);
  assert.equal(js.status, 200);
  const source = await js.text();
  for (const token of [
    "Experiment Chat",
    "Sessions",
    "New chat",
    "Session not found",
    "/api/sessions",
    "Delete this session?",
    "Confirm",
    "MAX_TURNS",
  ]) {
    assert.ok(source.includes(token), `bundle contains ${token}`);
  }
  const cssAsset = html.match(/href="(\/assets\/[^"]+\.css)"/);
  assert.ok(cssAsset, "built index references a hashed CSS asset");
  const css = await (await fetch(`${base}${cssAsset[1]}`)).text();
  assert.ok(css.includes("--sidebar-item-hover-bg"));
  assert.ok(css.includes("prefers-reduced-motion"));
});

test("sessions UI contract: create, list, follow-up masked, blocked zero bytes, delete", async () => {
  const created = await fetch(`${base}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "first prompt" }),
  });
  assert.equal(created.status, 201);
  const first = (await created.json()).session;
  assert.equal(first.id, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  assert.equal(first.turns[0].classification, "safe");

  const list = await (await fetch(`${base}/api/sessions`)).json();
  assert.equal(list.sessions.length, 1);
  assert.equal(list.sessions[0].id, first.id);

  const masked = await fetch(`${base}/api/sessions/${first.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "my email" }),
  });
  assert.equal(masked.status, 201);
  const maskedBody = await masked.json();
  assert.equal(maskedBody.session.turns[1].classification, "masked");
  assert.ok(maskedBody.session.turns[1].reply.includes("{EMAIL}"));

  const blocked = await fetch(`${base}/api/sessions/${first.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "invest advice" }),
  });
  assert.equal(blocked.status, 201);
  const blockedBody = await blocked.json();
  assert.equal(blockedBody.session.turns[2].classification, "blocked");
  assert.equal(blockedBody.session.turns[2].reply, null);

  const over = await fetch(`${base}/api/sessions/${first.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "turn four" }),
  });
  assert.equal(over.status, 400);
  assert.equal((await over.json()).key, "MAX_TURNS");

  const missing = await fetch(
    `${base}/api/sessions/33333333-3333-4333-8333-333333333333`,
  );
  assert.equal(missing.status, 404);

  const removed = await fetch(`${base}/api/sessions/${first.id}`, {
    method: "DELETE",
  });
  assert.equal(removed.status, 204);
  const after = await (await fetch(`${base}/api/sessions`)).json();
  assert.equal(after.sessions.length, 0);
});

test("static traversal negative: parent path is rejected", async () => {
  const res = await fetch(`${base}/..%2fpackage.json`);
  assert.notEqual(res.status, 200);
});
