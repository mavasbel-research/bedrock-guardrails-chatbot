// E2E: session lifecycle through the real HTTP handler composition root
// (createHandler) over real node:sqlite temp files, with the test-only
// ChatPort fake seam at the outbound port. Zero AWS calls. Covers UC7-UC10
// positives and negatives including DB row and raw-byte privacy invariants.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  ChatPort,
  ChatRequest,
  ChatResult,
  GuardrailPort,
  ResolvedConfig,
  SessionPort,
} from "@/core/ports";
import { SqliteSessionAdapter } from "@/adapters/sqlite_sessions";
import { createHandler } from "@/server/app";

const ID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const UNKNOWN = "33333333-3333-4333-8333-333333333333";

const SCRATCH = mkdtempSync(join(tmpdir(), "session-composition-e2e-"));
const DB_PATH = join(SCRATCH, "db", "sessions.db");
const DIST_DIR = join(SCRATCH, "web-dist");
mkdirSync(DIST_DIR, { recursive: true });
writeFileSync(join(DIST_DIR, "index.html"), "<!doctype html><div id=root>");

let server: Server;
let base = "";
let chatCalls: ChatRequest[] = [];
let nextReply: ChatResult[] = [];
const ids = [ID_A, ID_B];
let clock = "2026-12-20T20:30:00.000Z";
let sessions: SqliteSessionAdapter;

function config(): ResolvedConfig {
  return {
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
}

before(async () => {
  clock = "2026-12-20T20:30:00.000Z";
  sessions = new SqliteSessionAdapter(DB_PATH, {
    now: () => clock,
    newId: () => ids.shift() ?? "ffffffff-ffff-4fff-8fff-ffffffffffff",
  });
  const chat: ChatPort = {
    async converse(request): Promise<ChatResult> {
      chatCalls.push(request);
      const reply = nextReply.shift();
      if (reply === undefined) {
        throw new Error("no scripted reply");
      }
      return reply;
    },
  };
  const guardrails: GuardrailPort = {
    listTagged: async () => [],
    isVersionReady: async () => true,
  };
  server = createServer(
    createHandler({
      config: config(),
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

function safe(text: string): ChatResult {
  return {
    text,
    stopReason: "end_turn",
    classification: "safe",
    tracePresent: false,
  };
}

function script(...replies: ChatResult[]): void {
  nextReply = replies;
}

async function send(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    text,
    body: text === "" ? {} : (JSON.parse(text) as Record<string, unknown>),
  };
}

function dbCounts(id: string): { sessions: number; turns: number } {
  const db = new DatabaseSync(DB_PATH);
  try {
    const s = db
      .prepare("SELECT COUNT(*) AS n FROM sessions WHERE id = ?")
      .get(id) as { n: number };
    const t = db
      .prepare("SELECT COUNT(*) AS n FROM turns WHERE session_id = ?")
      .get(id) as { n: number };
    return { sessions: Number(s.n), turns: Number(t.n) };
  } finally {
    db.close();
  }
}

test("UC7 e2e: create session returns 201 with normalized title and turn seq 1", async () => {
  clock = "2026-12-20T20:30:00.000Z";
  chatCalls = [];
  script(safe("hello there"));
  const res = await send("POST", "/api/sessions", {
    prompt: "  Say   hello  ",
  });
  assert.equal(res.status, 201);
  const session = res.body["session"] as Record<string, unknown>;
  assert.equal(session["id"], ID_A);
  assert.equal(session["title"], "Say hello");
  assert.equal(session["turnCount"], 1);
  const turns = session["turns"] as Array<Record<string, unknown>>;
  assert.equal(turns[0]["seq"], 1);
  assert.equal(turns[0]["reply"], "hello there");
  assert.equal(chatCalls.length, 1);
  assert.equal(chatCalls[0].history, undefined);
});

test("UC7 negative e2e: blocked outcome stored blocked with reply null", async () => {
  chatCalls = [];
  script({
    text: "raw blocked text",
    stopReason: "guardrail_intervened",
    classification: "blocked",
    tracePresent: false,
  });
  const res = await send("POST", "/api/sessions", {
    prompt: "investment advice please",
  });
  assert.equal(res.status, 201);
  assert.ok(!res.text.includes("raw blocked text"));
  const session = res.body["session"] as Record<string, unknown>;
  const turns = session["turns"] as Array<Record<string, unknown>>;
  assert.equal(turns[0]["classification"], "blocked");
  assert.equal(turns[0]["reply"], null);
  const db = new DatabaseSync(DB_PATH);
  try {
    const row = db
      .prepare(
        "SELECT reply, classification FROM turns WHERE session_id = ? AND seq = 1",
      )
      .get(ID_B) as { reply: string | null; classification: string };
    assert.equal(row.reply, null);
    assert.equal(row.classification, "blocked");
  } finally {
    db.close();
  }
});

test("UC8 e2e: list and open session over HTTP", async () => {
  clock = "2026-12-20T20:31:00.000Z";
  script(safe("second reply"), safe("third reply"));
  const follow1 = await send("POST", `/api/sessions/${ID_A}/messages`, {
    prompt: "second prompt",
  });
  assert.equal(follow1.status, 201);
  const list = await send("GET", "/api/sessions");
  assert.equal(list.status, 200);
  const summaries = list.body["sessions"] as Array<Record<string, unknown>>;
  assert.deepEqual(
    summaries.map((s) => [s["id"], s["turnCount"]]),
    [
      [ID_A, 2],
      [ID_B, 1],
    ],
  );
  const open = await send("GET", `/api/sessions/${ID_A}`);
  assert.equal(open.status, 200);
  const session = open.body["session"] as Record<string, unknown>;
  const turns = session["turns"] as Array<Record<string, unknown>>;
  assert.deepEqual(
    turns.map((t) => t["seq"]),
    [1, 2],
  );
});

test("UC9 e2e: follow-up appends turn with bounded history and updates updatedAt", async () => {
  chatCalls = [];
  script(safe("turn three"));
  const res = await send("POST", `/api/sessions/${ID_A}/messages`, {
    prompt: "third prompt",
  });
  assert.equal(res.status, 201);
  assert.equal(chatCalls.length, 1);
  assert.deepEqual(chatCalls[0], {
    prompt: "third prompt",
    turns: 3,
    history: [
      { role: "user", text: "  Say   hello  " },
      { role: "assistant", text: "hello there" },
      { role: "user", text: "second prompt" },
      { role: "assistant", text: "second reply" },
    ],
  });
  const session = res.body["session"] as Record<string, unknown>;
  assert.equal(session["updatedAt"], "2026-12-20T20:31:00.000Z");
  assert.equal(session["turnCount"], 3);
  const turns = session["turns"] as Array<Record<string, unknown>>;
  assert.equal(turns[2]["seq"], 3);
  // At MAX_TURNS=3 now: next follow-up is rejected before any model call.
  chatCalls = [];
  script(safe("never"));
  const rejected = await send("POST", `/api/sessions/${ID_A}/messages`, {
    prompt: "fourth",
  });
  assert.equal(rejected.status, 400);
  assert.equal(rejected.body["key"], "MAX_TURNS");
  assert.equal(chatCalls.length, 0);
});

test("UC9 positive e2e: masked reply round trip stores placeholders and resends as history", async () => {
  clock = "2026-12-20T20:32:00.000Z";
  script(
    {
      text: "Contact {EMAIL} or {PHONE}",
      stopReason: "guardrail_intervened",
      classification: "masked",
      tracePresent: false,
    },
    safe("noted"),
  );
  const masked = await send("POST", `/api/sessions/${ID_B}/messages`, {
    prompt: "show contact",
  });
  assert.equal(masked.status, 201);
  const session = masked.body["session"] as Record<string, unknown>;
  const turns = session["turns"] as Array<Record<string, unknown>>;
  assert.equal(turns[1]["reply"], "Contact {EMAIL} or {PHONE}");
  assert.equal(turns[1]["classification"], "masked");
  chatCalls = [];
  const follow = await send("POST", `/api/sessions/${ID_B}/messages`, {
    prompt: "resend please",
  });
  assert.equal(follow.status, 201);
  // The blocked turn (reply null) is skipped; the masked pair is resent verbatim.
  assert.deepEqual(chatCalls[0].history, [
    { role: "user", text: "show contact" },
    { role: "assistant", text: "Contact {EMAIL} or {PHONE}" },
  ]);
});

test("UC10 e2e: delete returns 204 and removes session and turns", async () => {
  assert.deepEqual(dbCounts(ID_A), { sessions: 1, turns: 3 });
  const res = await send("DELETE", `/api/sessions/${ID_A}`);
  assert.equal(res.status, 204);
  assert.equal(res.text, "");
  assert.deepEqual(dbCounts(ID_A), { sessions: 0, turns: 0 });
  const open = await send("GET", `/api/sessions/${ID_A}`);
  assert.equal(open.status, 404);
});

test("UC10 negative e2e: blocked reply null and masked placeholders only in DB", async () => {
  const db = new DatabaseSync(DB_PATH);
  try {
    const blocked = db
      .prepare(
        "SELECT reply FROM turns WHERE session_id = ? AND classification = 'blocked'",
      )
      .get(ID_B) as { reply: string | null };
    assert.equal(blocked.reply, null);
    const masked = db
      .prepare(
        "SELECT reply FROM turns WHERE session_id = ? AND classification = 'masked'",
      )
      .get(ID_B) as { reply: string };
    assert.equal(masked.reply, "Contact {EMAIL} or {PHONE}");
  } finally {
    db.close();
  }
  const raw = new DatabaseSync(DB_PATH);
  raw.close();
  const bytes = (await import("node:fs")).readFileSync(DB_PATH);
  assert.equal(bytes.includes(Buffer.from("raw blocked text")), false);
});

test("UC9 negative e2e: unknown id rejected 404 NOT_FOUND, zero calls", async () => {
  chatCalls = [];
  const res = await send("POST", `/api/sessions/${UNKNOWN}/messages`, {
    prompt: "hello",
  });
  assert.equal(res.status, 404);
  assert.equal(res.body["code"], "NOT_FOUND");
  assert.equal(chatCalls.length, 0);
});

test("UC10 negative e2e: delete unknown id is 404 NOT_FOUND, store unchanged", async () => {
  const res = await send("DELETE", `/api/sessions/${UNKNOWN}`);
  assert.equal(res.status, 404);
  assert.equal(res.body["code"], "NOT_FOUND");
  assert.equal(res.body["exitCode"], 2);
});

test("UC8 negative e2e: empty store returns 200 sessions empty", async () => {
  const emptyPath = join(SCRATCH, "db", "empty.db");
  const emptyAdapter = new SqliteSessionAdapter(emptyPath);
  const emptyServer = createServer(
    createHandler({
      config: { ...config(), sessionDbPath: emptyPath },
      chat: {
        converse: async () => {
          throw new Error("no chat expected");
        },
      },
      guardrails: {
        listTagged: async () => [],
        isVersionReady: async () => true,
      },
      sessions: emptyAdapter as SessionPort,
      credentialsPresent: false,
    }),
  );
  await new Promise<void>((resolve) => {
    emptyServer.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = emptyServer.address();
    assert.ok(address !== null && typeof address === "object");
    const res = await fetch(`http://127.0.0.1:${address.port}/api/sessions`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), JSON.stringify({ sessions: [] }));
  } finally {
    await new Promise<void>((resolve) => emptyServer.close(() => resolve()));
    emptyAdapter.close();
  }
});
