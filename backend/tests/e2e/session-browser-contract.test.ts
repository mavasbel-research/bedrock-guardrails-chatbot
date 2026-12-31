// E2E: HTTP contract the browser session UI depends on, through the real
// handler composition root with real node:sqlite temp file and the
// test-only ChatPort fake seam. Zero AWS calls. Full browser rendering
// checks are added with the web build (Step 15).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  ChatPort,
  ChatResult,
  GuardrailPort,
  ResolvedConfig,
} from "@/core/ports";
import { SqliteSessionAdapter } from "@/adapters/sqlite_sessions";
import { createHandler } from "@/server/app";

const SCRATCH = mkdtempSync(join(tmpdir(), "session-browser-contract-"));
const DB_PATH = join(SCRATCH, "sessions.db");
const DIST_DIR = join(SCRATCH, "web-dist");
mkdirSync(DIST_DIR, { recursive: true });
writeFileSync(
  join(DIST_DIR, "index.html"),
  '<!doctype html><div id="root"></div>',
);

let server: Server;
let base = "";
let sessions: SqliteSessionAdapter;
const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

before(async () => {
  sessions = new SqliteSessionAdapter(DB_PATH, {
    now: () => "2026-12-20T20:30:00.000Z",
    newId: () => ID,
  });
  const config: ResolvedConfig = {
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
  const chat: ChatPort = {
    async converse(): Promise<ChatResult> {
      return {
        text: "hello from stub",
        stopReason: "end_turn",
        classification: "safe",
        tracePresent: false,
      };
    },
  };
  const guardrails: GuardrailPort = {
    listTagged: async () => [],
    isVersionReady: async () => true,
  };
  server = createServer(
    createHandler({
      config,
      chat,
      guardrails,
      sessions,
      credentialsPresent: false,
    }),
  );
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  sessions.close();
  rmSync(SCRATCH, { recursive: true, force: true });
});

test("UC7 e2e: browser contract serves app shell and creates a session", async () => {
  const shell = await fetch(`${base}/`);
  assert.equal(shell.status, 200);
  assert.ok((await shell.text()).includes('<div id="root">'));
  const created = await fetch(`${base}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Browser contract hello" }),
  });
  assert.equal(created.status, 201);
  const payload = (await created.json()) as {
    session: { id: string; title: string };
  };
  assert.equal(payload.session.id, ID);
  assert.equal(payload.session.title, "Browser contract hello");
});

test("UC8 e2e: browser contract hash route resolves stored session by id", async () => {
  const open = await fetch(`${base}/api/sessions/${ID}`);
  assert.equal(open.status, 200);
  const payload = (await open.json()) as {
    session: { turns: Array<{ seq: number; reply: string }> };
  };
  assert.equal(payload.session.turns[0].seq, 1);
  assert.equal(payload.session.turns[0].reply, "hello from stub");
});

test("UC8 negative e2e: browser contract unknown session returns 404 NOT_FOUND", async () => {
  const missing = await fetch(
    `${base}/api/sessions/33333333-3333-4333-8333-333333333333`,
  );
  assert.equal(missing.status, 404);
  const payload = (await missing.json()) as { code: string; exitCode: number };
  assert.equal(payload.code, "NOT_FOUND");
  assert.equal(payload.exitCode, 2);
});

test("UC10 e2e: browser contract delete returns 204 and session is gone", async () => {
  const removed = await fetch(`${base}/api/sessions/${ID}`, {
    method: "DELETE",
  });
  assert.equal(removed.status, 204);
  assert.equal(await removed.text(), "");
  const list = await fetch(`${base}/api/sessions`);
  assert.equal(await list.text(), JSON.stringify({ sessions: [] }));
});
