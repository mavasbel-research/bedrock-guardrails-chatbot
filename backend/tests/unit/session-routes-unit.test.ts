// Unit: session routes and static serving branches in src/server/app.ts with
// in-process fakes. No network, no AWS, no filesystem writes beyond the
// temp dist fixture created once for static cases.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

import { CliError } from "@/core/ports";
import type {
  ChatPort,
  ChatRequest,
  ChatResult,
  ResolvedConfig,
  SessionPort,
  SessionRecord,
} from "@/core/ports";
import { mimeForExt, type AppDeps } from "@/server/app";
import { invokeApp } from "../app-client.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const UNKNOWN = "33333333-3333-4333-8333-333333333333";
const T0 = "2026-12-20T20:30:00.000Z";

const DIST = mkdtempSync(join(tmpdir(), "unit-session-dist-"));
for (const [relative, content] of [
  ["index.html", "<!doctype html>"],
  ["data.bin", "bin"],
  ["sub/page.txt", "page"],
]) {
  const target = join(DIST, relative);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}
after(() => rmSync(DIST, { recursive: true, force: true }));

interface Reply {
  status: number;
  headers: Record<string, unknown>;
  text: string;
}

function config(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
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
    sessionDbPath: ":memory:",
    webDistDir: DIST,
    ...overrides,
  };
}

function session(turns: SessionRecord["turns"]): SessionRecord {
  return {
    id: ID,
    title: "t",
    createdAt: T0,
    updatedAt: T0,
    turnCount: turns.length,
    turns,
  };
}

function turn(
  seq: number,
  reply: string | null = `r${seq}`,
): SessionRecord["turns"][number] {
  return {
    seq,
    prompt: `p${seq}`,
    reply,
    classification: reply === null ? "blocked" : "safe",
    stopReason: reply === null ? "guardrail_intervened" : "end_turn",
    createdAt: T0,
  };
}

function port(overrides: Partial<SessionPort> = {}): SessionPort {
  const fail = async (): Promise<never> => {
    throw new Error("unexpected call");
  };
  return {
    create: overrides.create ?? fail,
    list: overrides.list ?? fail,
    get: overrides.get ?? fail,
    appendTurn: overrides.appendTurn ?? fail,
    rename: overrides.rename ?? fail,
    delete: overrides.delete ?? fail,
  };
}

function deps(
  options: {
    sessions?: Partial<SessionPort>;
    converse?: (request: ChatRequest) => Promise<ChatResult>;
    config?: Partial<ResolvedConfig>;
  } = {},
): { appDeps: AppDeps; chatCalls: ChatRequest[] } {
  const chatCalls: ChatRequest[] = [];
  const converse =
    options.converse ??
    (async (): Promise<ChatResult> => ({
      text: "ok",
      stopReason: "end_turn",
      classification: "safe",
      tracePresent: false,
    }));
  const chat: ChatPort = {
    async converse(request) {
      chatCalls.push(request);
      return converse(request);
    },
  };
  return {
    appDeps: {
      config: config(options.config),
      chat,
      guardrails: {
        listTagged: async () => [],
        isVersionReady: async () => true,
      },
      sessions: port(options.sessions),
      credentialsPresent: true,
    },
    chatCalls,
  };
}

function invoke(
  appDeps: AppDeps,
  method: string,
  url: string,
  body?: string,
): Promise<Reply> {
  return invokeApp(appDeps, method, url, body);
}

function json(reply: Reply): Record<string, unknown> {
  return JSON.parse(reply.text) as Record<string, unknown>;
}

test("create session: 201 with title from prompt and blocked reply null", async () => {
  const inputs: unknown[] = [];
  const { appDeps, chatCalls } = deps({
    converse: async () => ({
      text: "denied",
      stopReason: "guardrail_intervened",
      classification: "blocked",
      tracePresent: false,
    }),
    sessions: {
      create: async (input) => {
        inputs.push(input);
        return session([turn(1, null)]);
      },
    },
  });
  const reply = await invoke(
    appDeps,
    "POST",
    "/api/sessions",
    JSON.stringify({ prompt: "  Hi   there " }),
  );
  assert.equal(reply.status, 201);
  assert.deepEqual(inputs, [
    {
      title: "Hi there",
      firstTurn: {
        prompt: "  Hi   there ",
        reply: null,
        classification: "blocked",
        stopReason: "guardrail_intervened",
      },
    },
  ]);
  assert.equal(chatCalls.length, 1);
});

test("create session: masked keeps reply text and 400 prompt cases", async () => {
  const { appDeps } = deps({
    converse: async () => ({
      text: "Email {EMAIL}",
      stopReason: "end_turn",
      classification: "masked",
      tracePresent: false,
    }),
    sessions: {
      create: async (input) => {
        assert.equal(input.firstTurn.reply, "Email {EMAIL}");
        return session([turn(1, "Email {EMAIL}")]);
      },
    },
  });
  assert.equal(
    (
      await invoke(
        appDeps,
        "POST",
        "/api/sessions",
        JSON.stringify({ prompt: "x" }),
      )
    ).status,
    201,
  );
  for (const body of [
    "{bad",
    "[]",
    "null",
    JSON.stringify({}),
    JSON.stringify({ prompt: "" }),
    JSON.stringify({ prompt: 3 }),
    JSON.stringify({ prompt: "x", extra: true }),
  ]) {
    const reply = await invoke(appDeps, "POST", "/api/sessions", body);
    assert.equal(reply.status, 400, body);
    assert.equal(json(reply)["key"], "prompt", body);
  }
});

test("list sessions: 200 sessions verbatim", async () => {
  const { appDeps } = deps({
    sessions: {
      list: async () => [
        {
          id: ID,
          title: "t",
          createdAt: T0,
          updatedAt: T0,
          turnCount: 1,
        },
      ],
    },
  });
  const reply = await invoke(appDeps, "GET", "/api/sessions");
  assert.equal(reply.status, 200);
  assert.equal(json(reply)["sessions"] instanceof Array, true);
});

test("get session: invalid id, null record, and hit", async () => {
  const seen: string[] = [];
  const { appDeps } = deps({
    sessions: {
      get: async (id) => {
        seen.push(id);
        return id === ID ? session([turn(1)]) : null;
      },
    },
  });
  assert.equal(
    (await invoke(appDeps, "GET", "/api/sessions/event")).status,
    404,
  );
  assert.deepEqual(seen, []);
  assert.equal(
    (await invoke(appDeps, "GET", `/api/sessions/${UNKNOWN}`)).status,
    404,
  );
  assert.equal(
    (await invoke(appDeps, "GET", `/api/sessions/${ID}`)).status,
    200,
  );
  assert.deepEqual(seen, [UNKNOWN, ID]);
});

test("append: invalid id, null record, masked history, append null", async () => {
  const { appDeps, chatCalls } = deps({
    converse: async () => ({
      text: "masked reply",
      stopReason: "end_turn",
      classification: "masked",
      tracePresent: false,
    }),
    sessions: {
      get: async (id) => (id === ID ? session([turn(1), turn(2, null)]) : null),
      appendTurn: async (id) =>
        id === ID ? session([turn(1), turn(2)]) : null,
    },
  });
  assert.equal(
    (
      await invoke(
        appDeps,
        "POST",
        `/api/sessions/bad/messages`,
        JSON.stringify({ prompt: "x" }),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await invoke(
        appDeps,
        "POST",
        `/api/sessions/${UNKNOWN}/messages`,
        JSON.stringify({ prompt: "x" }),
      )
    ).status,
    404,
  );
  assert.equal(chatCalls.length, 0);
  const ok = await invoke(
    appDeps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "x" }),
  );
  assert.equal(ok.status, 201);
  // blocked turn seq 2 (reply null) is excluded from history
  assert.deepEqual(chatCalls[0].history, [
    { role: "user", text: "p1" },
    { role: "assistant", text: "r1" },
  ]);
  const blocked = await invoke(
    appDeps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "x" }),
  );
  assert.equal(blocked.status, 201);
});

test("append: blocked converse result stores reply null", async () => {
  let storedReply: string | null = "sentinel";
  const { appDeps } = deps({
    converse: async () => ({
      text: "raw blocked text",
      stopReason: "guardrail_intervened",
      classification: "blocked",
      tracePresent: false,
    }),
    sessions: {
      get: async () => session([turn(1)]),
      appendTurn: async (_id, t) => {
        storedReply = t.reply;
        return session([turn(1), turn(2, null)]);
      },
    },
  });
  const reply = await invoke(
    appDeps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "denied" }),
  );
  assert.equal(reply.status, 201);
  assert.equal(storedReply, null);
});

test("append: appendTurn null result maps to 404", async () => {
  const { appDeps } = deps({
    sessions: {
      get: async () => session([turn(1)]),
      appendTurn: async () => null,
    },
  });
  const reply = await invoke(
    appDeps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "x" }),
  );
  assert.equal(reply.status, 404);
  assert.equal(json(reply)["code"], "NOT_FOUND");
});

test("append: caps rejected at MAX_TURNS and MAX_TOKENS", async () => {
  const { appDeps, chatCalls } = deps({
    config: { maxTurns: 1, maxTokens: 1 },
    sessions: { get: async () => session([turn(1)]) },
  });
  const overTurns = await invoke(
    appDeps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "ok" }),
  );
  assert.equal(overTurns.status, 400);
  assert.equal(json(overTurns)["key"], "MAX_TURNS");
  const { appDeps: longDeps } = deps({
    config: { maxTurns: 3, maxTokens: 1 },
    sessions: { get: async () => session([turn(1)]) },
  });
  const overTokens = await invoke(
    longDeps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "longer than one token" }),
  );
  assert.equal(overTokens.status, 400);
  assert.equal(json(overTokens)["key"], "MAX_TOKENS");
  assert.equal(chatCalls.length, 0);
});

test("append: bad prompt body is 400 naming prompt before caps", async () => {
  const { appDeps } = deps({
    sessions: { get: async () => session([turn(1)]) },
  });
  for (const body of [
    JSON.stringify({}),
    JSON.stringify({ prompt: " " }),
    JSON.stringify({ prompt: "x", y: 1 }),
  ]) {
    const reply = await invoke(
      appDeps,
      "POST",
      `/api/sessions/${ID}/messages`,
      body,
    );
    assert.equal(reply.status, 400);
    assert.equal(json(reply)["key"], "prompt");
  }
});

test("delete: invalid id, not deleted, deleted", async () => {
  const { appDeps } = deps({
    sessions: {
      delete: async (id) => id === ID,
    },
  });
  assert.equal(
    (await invoke(appDeps, "DELETE", "/api/sessions/event")).status,
    404,
  );
  assert.equal(
    (await invoke(appDeps, "DELETE", `/api/sessions/${UNKNOWN}`)).status,
    404,
  );
  const ok = await invoke(appDeps, "DELETE", `/api/sessions/${ID}`);
  assert.equal(ok.status, 204);
  assert.equal(ok.text, "");
});

test("session errors: CliError and generic map to JSON error responses", async () => {
  for (const error of [new CliError(3, "store down"), new Error("boom")]) {
    const { appDeps } = deps({
      sessions: {
        list: async () => {
          throw error;
        },
      },
    });
    const reply = await invoke(appDeps, "GET", "/api/sessions");
    assert.equal(reply.status, 502);
    assert.equal(json(reply)["code"], "DEPENDENCY_ERROR");
  }
});

test("static unit: query strings, unknown ext mime, nested files and missing file", async () => {
  const { appDeps } = deps();
  const withQuery = await invoke(appDeps, "GET", "/index.html?x=1");
  assert.equal(withQuery.status, 200);
  assert.equal(withQuery.headers["content-type"], "text/html; charset=utf-8");
  const bin = await invoke(appDeps, "GET", "/data.bin");
  assert.equal(bin.headers["content-type"], "application/octet-stream");
  assert.equal(mimeForExt(".unknown"), "application/octet-stream");
  const nested = await invoke(appDeps, "GET", "/sub/page.txt");
  assert.equal(nested.status, 200);
  const missing = await invoke(appDeps, "GET", "/python3");
  assert.equal(missing.status, 404);
  const unknownApi = await invoke(appDeps, "GET", "/api/unknown");
  assert.equal(unknownApi.status, 404);
  assert.equal(json(unknownApi)["code"], "NOT_FOUND");
});

test("session routes: unhandled methods fall through to 405 BAD_INPUT", async () => {
  const { appDeps } = deps();
  for (const [method, url] of [
    ["PATCH", "/api/sessions"],
    ["PUT", `/api/sessions/${ID}`],
    ["GET", `/api/sessions/${ID}/messages`],
  ] as const) {
    const reply = await invoke(appDeps, method, url);
    assert.equal(reply.status, 405, `${method} ${url}`);
    assert.equal(json(reply)["code"], "BAD_INPUT");
    assert.ok(String(json(reply)["message"]).includes(`method ${method}`));
  }
});

test("static unit: missing dist and missing index map to 502", async () => {
  const missingRoot = join(DIST, "absent");
  const { appDeps: a } = deps({ config: { webDistDir: missingRoot } });
  const r1 = await invoke(a, "GET", "/");
  assert.equal(r1.status, 502);
  assert.equal(json(r1)["exitCode"], 3);
  const { appDeps: b } = deps({ config: { webDistDir: missingRoot } });
  const r2 = await invoke(b, "GET", "/other.txt");
  assert.equal(r2.status, 502);
  const empty = mkdtempSync(join(tmpdir(), "unit-empty-dist-"));
  try {
    const { appDeps: c } = deps({ config: { webDistDir: empty } });
    assert.equal((await invoke(c, "GET", "/")).status, 502);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("rename route: 200 updates title, 400 invalid body, 404 missing or bad id", async () => {
  let renamedTitle = "";
  const { appDeps } = deps({
    sessions: {
      rename: async (id, title) => {
        renamedTitle = `${id}:${title}`;
        return session([]);
      },
    },
  });
  const ok = await invoke(
    appDeps,
    "PATCH",
    `/api/sessions/${ID}`,
    JSON.stringify({ title: "  New name " }),
  );
  assert.equal(ok.status, 200);
  assert.equal(renamedTitle, `${ID}:New name`);
  for (const body of [
    JSON.stringify({ title: "" }),
    JSON.stringify({ title: "x", extra: true }),
    JSON.stringify({}),
  ]) {
    const bad = await invoke(appDeps, "PATCH", `/api/sessions/${ID}`, body);
    assert.equal(bad.status, 400);
    assert.equal(json(bad)["code"], "BAD_INPUT");
  }
  const badId = await invoke(
    appDeps,
    "PATCH",
    "/api/sessions/not-a-uuid",
    JSON.stringify({ title: "x" }),
  );
  assert.equal(badId.status, 404);
  const { appDeps: missing } = deps({
    sessions: { rename: async () => null },
  });
  const gone = await invoke(
    missing,
    "PATCH",
    `/api/sessions/${UNKNOWN}`,
    JSON.stringify({ title: "x" }),
  );
  assert.equal(gone.status, 404);
});

test("resources route: GET returns check-mode report from tagged guardrails", async () => {
  const { appDeps } = deps();
  appDeps.guardrails.listTagged = async () => [
    { id: "g-1", arn: "arn:aws:bedrock:us-east-1:1:guardrail/g-1" },
  ];
  const reply = await invoke(appDeps, "GET", "/api/resources");
  assert.equal(reply.status, 200);
  const body = json(reply);
  assert.equal(body["checkMode"], true);
  assert.equal(body["deleted"], false);
  assert.deepEqual(body["taggedGuardrails"], [
    { id: "g-1", arn: "arn:aws:bedrock:us-east-1:1:guardrail/g-1" },
  ]);
});

test("teardown-prove: 'no' budget note when lifecycle deleted no budget", async () => {
  const { appDeps } = deps();
  appDeps.lifecycle = {
    ensure: async (config) => ({
      guardrailId: config.guardrailId,
      createdGuardrail: false,
      createdBudget: false,
    }),
    destroy: async () => ({
      taggedGuardrails: [],
      deletedGuardrails: 0,
      deletedBudget: false,
    }),
  };
  const reply = await invoke(appDeps, "POST", "/api/teardown-prove");
  assert.equal(reply.status, 200);
  assert.ok(String(json(reply)["note"]).includes("budget no"));
});
