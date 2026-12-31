// Component: sessions routes, static serving and startup negatives through
// createHandler with fakes at ChatPort/GuardrailPort/SessionPort. Zero AWS.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

import { CliError, missingDependency } from "@/core/ports";
import type {
  ChatPort,
  ChatRequest,
  ChatResult,
  GuardrailPort,
  ResolvedConfig,
  SessionPort,
  SessionRecord,
  SessionSummary,
  TurnRecord,
} from "@/core/ports";
import type { AppDeps } from "@/server/app";
import { invokeApp } from "../app-client.ts";
import { main } from "@/server/index";
import { fakeLifecycle } from "../fake-lifecycle.ts";
import {
  fakeGuardrail,
  fakeSessions,
  makeConfig,
  makeDistFixture,
} from "./fakes.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";
const UNKNOWN = "33333333-3333-4333-8333-333333333333";
const T0 = "2026-12-20T20:30:00.000Z";
const T1 = "2026-12-20T20:31:00.000Z";

const DIST = makeDistFixture();
after(() => DIST.cleanup());

interface Recorded {
  status: number;
  headers: Record<string, unknown>;
  text: string;
}

function invoke(
  deps: AppDeps,
  method: string,
  url: string,
  body?: string,
): Promise<Recorded> {
  return invokeApp(deps, method, url, body);
}

function json(recorded: Recorded): Record<string, unknown> {
  return JSON.parse(recorded.text) as Record<string, unknown>;
}

function turn(seq: number, overrides: Partial<TurnRecord> = {}): TurnRecord {
  return {
    seq,
    prompt: `prompt ${seq}`,
    reply: `reply ${seq}`,
    classification: "safe",
    stopReason: "end_turn",
    createdAt: T0,
    ...overrides,
  };
}

function record(overrides: Partial<SessionRecord> = {}): SessionRecord {
  const turns = overrides.turns ?? [turn(1)];
  return {
    id: ID,
    title: "Hello",
    createdAt: T0,
    updatedAt: T0,
    turnCount: turns.length,
    turns,
    ...overrides,
  };
}

function summary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: ID,
    title: "Hello",
    createdAt: T0,
    updatedAt: T0,
    turnCount: 1,
    ...overrides,
  };
}

function safe(text: string): ChatResult {
  return {
    text,
    stopReason: "end_turn",
    classification: "safe",
    tracePresent: false,
  };
}

interface ChatCall {
  request: ChatRequest;
  config: ResolvedConfig;
}

function depsWith(options: {
  sessions?: SessionPort;
  guardrails?: GuardrailPort;
  converse?: (request: ChatRequest) => Promise<ChatResult>;
  config?: Partial<ResolvedConfig>;
}): { deps: AppDeps; chatCalls: ChatCall[]; sessionCalls: string[] } {
  const chatCalls: ChatCall[] = [];
  const sessionCalls: string[] = [];
  const converse = options.converse ?? (async () => safe("hi from model"));
  const chat: ChatPort = {
    async converse(request, config) {
      chatCalls.push({ request, config });
      return converse(request);
    },
  };
  const base = fakeSessions({
    create: async (input) => {
      sessionCalls.push("create");
      return record({
        title: input.title,
        turns: [
          turn(1, {
            prompt: input.firstTurn.prompt,
            reply: input.firstTurn.reply,
            classification: input.firstTurn.classification,
            stopReason: input.firstTurn.stopReason,
          }),
        ],
      });
    },
  });
  const sessions: SessionPort = {
    create: async (input) => {
      if (options.sessions === undefined) {
        return base.create(input);
      }
      sessionCalls.push("create");
      return options.sessions.create(input);
    },
    list: async () => {
      sessionCalls.push("list");
      return options.sessions === undefined
        ? base.list()
        : options.sessions.list();
    },
    get: async (id) => {
      sessionCalls.push("get");
      return options.sessions === undefined
        ? base.get(id)
        : options.sessions.get(id);
    },
    appendTurn: async (id, t) => {
      sessionCalls.push("appendTurn");
      return options.sessions === undefined
        ? base.appendTurn(id, t)
        : options.sessions.appendTurn(id, t);
    },
    rename: async (id, title) => {
      sessionCalls.push("rename");
      return options.sessions === undefined
        ? base.rename(id, title)
        : options.sessions.rename(id, title);
    },
    delete: async (id) => {
      sessionCalls.push("delete");
      return options.sessions === undefined
        ? base.delete(id)
        : options.sessions.delete(id);
    },
  };
  return {
    deps: {
      config: makeConfig({ webDistDir: DIST.dir, ...options.config }),
      chat,
      guardrails: options.guardrails ?? fakeGuardrail([], { tag: "" }),
      sessions,
      credentialsPresent: true,
    },
    chatCalls,
    sessionCalls,
  };
}

test("uc7_1 create valid: 201 session with normalized title, one converse call without history", async () => {
  const { deps, chatCalls } = depsWith({});
  const recorded = await invoke(
    deps,
    "POST",
    "/api/sessions",
    JSON.stringify({ prompt: "  Hello   world  " }),
  );
  assert.equal(recorded.status, 201);
  assert.equal(recorded.headers["content-type"], "application/json");
  const body = json(recorded) as { session: SessionRecord };
  assert.deepEqual(Object.keys(body), ["session"]);
  assert.equal(body.session.title, "Hello world");
  assert.equal(body.session.turnCount, 1);
  assert.equal(body.session.turns[0].seq, 1);
  assert.equal(chatCalls.length, 1);
  assert.deepEqual(chatCalls[0].request, {
    prompt: "  Hello   world  ",
    turns: 1,
  });
  assert.equal(chatCalls[0].config.guardrailId, deps.config.guardrailId);
});

test("uc7_n4 blocked outcome: 201 with reply null and blocked classification, not 403", async () => {
  const { deps } = depsWith({
    converse: async () => ({
      text: "raw denied text",
      stopReason: "guardrail_intervened",
      classification: "blocked",
      tracePresent: true,
    }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    "/api/sessions",
    JSON.stringify({ prompt: "give investment advice" }),
  );
  assert.equal(recorded.status, 201);
  assert.ok(!recorded.text.includes("raw denied text"));
  const body = json(recorded) as { session: SessionRecord };
  assert.equal(body.session.turns[0].classification, "blocked");
  assert.equal(body.session.turns[0].reply, null);
  assert.equal(body.session.turns[0].stopReason, "guardrail_intervened");
});

test("uc7_n1 empty, whitespace, missing, non-string, extra key, malformed body: 400 key prompt, zero calls", async () => {
  for (const body of [
    JSON.stringify({ prompt: "" }),
    JSON.stringify({ prompt: "   " }),
    JSON.stringify({}),
    JSON.stringify({ prompt: 42 }),
    JSON.stringify({ prompt: null }),
    JSON.stringify({ prompt: "hi", extra: 1 }),
    "{not json",
    "[]",
    "null",
    '"text"',
  ]) {
    const { deps, chatCalls, sessionCalls } = depsWith({});
    const recorded = await invoke(deps, "POST", "/api/sessions", body);
    assert.equal(recorded.status, 400, body);
    const error = json(recorded);
    assert.equal(error["code"], "BAD_INPUT", body);
    assert.equal(error["exitCode"], 2, body);
    assert.equal(error["key"], "prompt", body);
    assert.equal(chatCalls.length, 0, body);
    assert.equal(sessionCalls.length, 0, body);
  }
});

test("uc7_n2 prompt over MAX_TOKENS: 400 key MAX_TOKENS, zero calls", async () => {
  const { deps, chatCalls, sessionCalls } = depsWith({
    config: { maxTokens: 4 },
  });
  const recorded = await invoke(
    deps,
    "POST",
    "/api/sessions",
    JSON.stringify({ prompt: "x".repeat(17) }),
  );
  assert.equal(recorded.status, 400);
  assert.equal(json(recorded)["key"], "MAX_TOKENS");
  assert.equal(chatCalls.length, 0);
  assert.equal(sessionCalls.length, 0);
});

test("uc7_n3 dependency failure: CliError 3 and generic Error map to 502, zero store calls", async () => {
  for (const failure of [
    missingDependency("missing dependency @aws-sdk/client-bedrock-runtime"),
    new Error("socket hang up"),
  ]) {
    const { deps, sessionCalls } = depsWith({
      converse: async () => {
        throw failure;
      },
    });
    const recorded = await invoke(
      deps,
      "POST",
      "/api/sessions",
      JSON.stringify({ prompt: "Hello" }),
    );
    assert.equal(recorded.status, 502);
    assert.equal(json(recorded)["code"], "DEPENDENCY_ERROR");
    assert.equal(json(recorded)["exitCode"], 3);
    assert.equal(sessionCalls.length, 0);
  }
});

test("uc7_n2 store failure after converse: create rejection maps to 502", async () => {
  const sessions = fakeSessions({
    create: async () => {
      throw new CliError(3, "session store unavailable");
    },
  });
  const { deps } = depsWith({ sessions });
  const recorded = await invoke(
    deps,
    "POST",
    "/api/sessions",
    JSON.stringify({ prompt: "Hello" }),
  );
  assert.equal(recorded.status, 502);
  assert.equal(json(recorded)["exitCode"], 3);
});

test("uc8_1 list ordered: 200 sessions array verbatim, zero chat calls", async () => {
  const summaries = [summary({ id: ID2, updatedAt: T1 }), summary({ id: ID })];
  const { deps, chatCalls } = depsWith({
    sessions: fakeSessions({ list: async () => summaries }),
  });
  const recorded = await invoke(deps, "GET", "/api/sessions");
  assert.equal(recorded.status, 200);
  assert.deepEqual(json(recorded), { sessions: summaries });
  assert.equal(chatCalls.length, 0);
});

test("uc8_n2 empty store: 200 sessions []", async () => {
  const { deps } = depsWith({
    sessions: fakeSessions({ list: async () => [] }),
  });
  const recorded = await invoke(deps, "GET", "/api/sessions");
  assert.equal(recorded.status, 200);
  assert.equal(recorded.text, JSON.stringify({ sessions: [] }));
});

test("uc8_2 get known id: 200 session with ascending turns", async () => {
  const session = record({ turns: [turn(1), turn(2)] });
  const { deps, chatCalls } = depsWith({
    sessions: fakeSessions({ get: async () => session }),
  });
  const recorded = await invoke(deps, "GET", `/api/sessions/${ID}`);
  assert.equal(recorded.status, 200);
  assert.deepEqual(json(recorded), { session });
  assert.equal(chatCalls.length, 0);
});

test("uc8_n1 unknown or invalid id: 404 NOT_FOUND exact body, zero store lookup for invalid", async () => {
  const reads: string[] = [];
  const { deps } = depsWith({
    sessions: fakeSessions({
      get: async (id) => {
        reads.push(id);
        return null;
      },
    }),
  });
  for (const id of [
    "event",
    "not-a-uuid",
    "11111111-1111-4111-8111-11111111111z",
  ]) {
    const recorded = await invoke(deps, "GET", `/api/sessions/${id}`);
    assert.equal(recorded.status, 404, id);
    assert.deepEqual(json(recorded), {
      code: "NOT_FOUND",
      message: `session not found: ${id}`,
      exitCode: 2,
    });
  }
  assert.deepEqual(reads, []);
  const recorded = await invoke(deps, "GET", `/api/sessions/${UNKNOWN}`);
  assert.equal(recorded.status, 404);
  assert.deepEqual(json(recorded), {
    code: "NOT_FOUND",
    message: `session not found: ${UNKNOWN}`,
    exitCode: 2,
  });
  assert.deepEqual(reads, [UNKNOWN]);
});

test("uc9_1 follow-up under cap: history window from prior turns, appendTurn once, 201", async () => {
  const prior = record({
    turns: [
      turn(1),
      turn(2, {
        reply: "Contact {EMAIL} or {PHONE}",
        classification: "masked",
      }),
    ],
  });
  const appended = record({
    updatedAt: T1,
    turns: [
      ...prior.turns,
      turn(3, { prompt: "more", reply: "hi from model" }),
    ],
  });
  const appendInputs: Array<{
    id: string;
    turn: Omit<TurnRecord, "seq" | "createdAt">;
  }> = [];
  const { deps, chatCalls } = depsWith({
    sessions: fakeSessions({
      get: async () => prior,
      appendTurn: async (id, t) => {
        appendInputs.push({ id, turn: t });
        return appended;
      },
    }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "more" }),
  );
  assert.equal(recorded.status, 201);
  assert.equal(chatCalls.length, 1);
  assert.deepEqual(chatCalls[0].request, {
    prompt: "more",
    turns: 3,
    history: [
      { role: "user", text: "prompt 1" },
      { role: "assistant", text: "reply 1" },
      { role: "user", text: "prompt 2" },
      { role: "assistant", text: "Contact {EMAIL} or {PHONE}" },
    ],
  });
  assert.deepEqual(appendInputs, [
    {
      id: ID,
      turn: {
        prompt: "more",
        reply: "hi from model",
        classification: "safe",
        stopReason: "end_turn",
      },
    },
  ]);
  assert.deepEqual(json(recorded), { session: appended });
});

test("uc9_2 masked result: stored verbatim with classification masked, reply in body", async () => {
  const appended = record({
    turns: [
      turn(1),
      turn(2, {
        prompt: "mail me",
        reply: "Contact {EMAIL} or {PHONE}",
        classification: "masked",
      }),
    ],
  });
  const { deps } = depsWith({
    converse: async () => ({
      text: "Contact {EMAIL} or {PHONE}",
      stopReason: "end_turn",
      classification: "masked",
      tracePresent: true,
    }),
    sessions: fakeSessions({
      get: async () => record({ turns: [turn(1)] }),
      appendTurn: async () => appended,
    }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "mail me" }),
  );
  assert.equal(recorded.status, 201);
  const body = json(recorded) as { session: SessionRecord };
  assert.equal(body.session.turns[1].classification, "masked");
  assert.equal(body.session.turns[1].reply, "Contact {EMAIL} or {PHONE}");
});

test("uc9_1 blocked follow-up: stored with reply null", async () => {
  const stored: Array<{ reply: string | null }> = [];
  const { deps } = depsWith({
    converse: async () => ({
      text: "secret denied text",
      stopReason: "guardrail_intervened",
      classification: "blocked",
      tracePresent: true,
    }),
    sessions: fakeSessions({
      get: async () => record({ turns: [turn(1)] }),
      appendTurn: async (_id, t) => {
        stored.push({ reply: t.reply });
        return record({ turns: [turn(1), turn(2, { reply: null })] });
      },
    }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "denied" }),
  );
  assert.equal(recorded.status, 201);
  assert.deepEqual(stored, [{ reply: null }]);
});

test("uc9_n1 session at MAX_TURNS: 400 key MAX_TURNS exact message, zero append/chat", async () => {
  const { deps, chatCalls, sessionCalls } = depsWith({
    config: { maxTurns: 3 },
    sessions: fakeSessions({
      get: async () => record({ turns: [turn(1), turn(2), turn(3)] }),
    }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "fourth" }),
  );
  assert.equal(recorded.status, 400);
  assert.deepEqual(json(recorded), {
    code: "BAD_INPUT",
    message: "MAX_TURNS: requested 4 turn(s) exceeds cap of 3",
    exitCode: 2,
    key: "MAX_TURNS",
  });
  assert.equal(chatCalls.length, 0);
  assert.equal(sessionCalls.filter((c) => c === "appendTurn").length, 0);
});

test("uc9 under-cap boundary: session with one turn at MAX_TURNS 2 accepts seq 2", async () => {
  const { deps } = depsWith({
    config: { maxTurns: 2 },
    sessions: fakeSessions({
      get: async () => record({ turns: [turn(1)] }),
      appendTurn: async () => record({ turns: [turn(1), turn(2)] }),
    }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "second" }),
  );
  assert.equal(recorded.status, 201);
});

test("uc9_n2 unknown id: 404 NOT_FOUND, zero append/chat", async () => {
  const { deps, chatCalls, sessionCalls } = depsWith({
    sessions: fakeSessions({ get: async () => null }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${UNKNOWN}/messages`,
    JSON.stringify({ prompt: "hello" }),
  );
  assert.equal(recorded.status, 404);
  assert.equal(json(recorded)["code"], "NOT_FOUND");
  assert.equal(chatCalls.length, 0);
  assert.equal(sessionCalls.includes("appendTurn"), false);
});

test("uc9_n2 appendTurn returns null after converse: 404 NOT_FOUND", async () => {
  const { deps } = depsWith({
    sessions: fakeSessions({
      get: async () => record({ turns: [turn(1)] }),
      appendTurn: async () => null,
    }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "hello" }),
  );
  assert.equal(recorded.status, 404);
  assert.equal(json(recorded)["code"], "NOT_FOUND");
});

test("uc9_n3 over MAX_TOKENS on follow-up: 400 key MAX_TOKENS, zero append/chat", async () => {
  const { deps, chatCalls, sessionCalls } = depsWith({
    config: { maxTokens: 4 },
    sessions: fakeSessions({ get: async () => record({ turns: [turn(1)] }) }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "x".repeat(17) }),
  );
  assert.equal(recorded.status, 400);
  assert.equal(json(recorded)["key"], "MAX_TOKENS");
  assert.equal(chatCalls.length, 0);
  assert.equal(sessionCalls.includes("appendTurn"), false);
});

test("uc9_n4 converse failure on follow-up: 502, appendTurn not called", async () => {
  const { deps, sessionCalls } = depsWith({
    converse: async () => {
      throw new CliError(3, "bedrock:Converse failed");
    },
    sessions: fakeSessions({ get: async () => record({ turns: [turn(1)] }) }),
  });
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/${ID}/messages`,
    JSON.stringify({ prompt: "hello" }),
  );
  assert.equal(recorded.status, 502);
  assert.equal(json(recorded)["exitCode"], 3);
  assert.equal(sessionCalls.includes("appendTurn"), false);
});

test("uc9 invalid/extra body on follow-up: 400 key prompt, zero chat/append", async () => {
  for (const body of [
    JSON.stringify({ prompt: "" }),
    JSON.stringify({ prompt: "hi", x: 1 }),
    "{bad",
  ]) {
    const { deps, chatCalls, sessionCalls } = depsWith({
      sessions: fakeSessions({ get: async () => record({ turns: [turn(1)] }) }),
    });
    const recorded = await invoke(
      deps,
      "POST",
      `/api/sessions/${ID}/messages`,
      body,
    );
    assert.equal(recorded.status, 400, body);
    assert.equal(json(recorded)["key"], "prompt", body);
    assert.equal(chatCalls.length, 0, body);
    assert.equal(sessionCalls.includes("appendTurn"), false, body);
  }
});

test("uc9 invalid id on follow-up: 404 NOT_FOUND before body validation", async () => {
  const { deps, chatCalls } = depsWith({});
  const recorded = await invoke(
    deps,
    "POST",
    `/api/sessions/event/messages`,
    JSON.stringify({ prompt: "" }),
  );
  assert.equal(recorded.status, 404);
  assert.equal(chatCalls.length, 0);
});

test("uc10_1 delete known: 204 empty body, delete called once", async () => {
  const deletions: string[] = [];
  const { deps, chatCalls } = depsWith({
    sessions: fakeSessions({
      delete: async (id) => {
        deletions.push(id);
        return true;
      },
    }),
  });
  const recorded = await invoke(deps, "DELETE", `/api/sessions/${ID}`);
  assert.equal(recorded.status, 204);
  assert.equal(recorded.text, "");
  assert.equal(recorded.headers["content-type"], undefined);
  assert.deepEqual(deletions, [ID]);
  assert.equal(chatCalls.length, 0);
});

test("uc10_n1 delete unknown: 404 NOT_FOUND exact body", async () => {
  const { deps } = depsWith({
    sessions: fakeSessions({ delete: async () => false }),
  });
  const recorded = await invoke(deps, "DELETE", `/api/sessions/${UNKNOWN}`);
  assert.equal(recorded.status, 404);
  assert.deepEqual(json(recorded), {
    code: "NOT_FOUND",
    message: `session not found: ${UNKNOWN}`,
    exitCode: 2,
  });
});

test("uc10 delete dependency failure: 502 exit 3", async () => {
  const { deps } = depsWith({
    sessions: fakeSessions({
      delete: async () => {
        throw new Error("database is locked");
      },
    }),
  });
  const recorded = await invoke(deps, "DELETE", `/api/sessions/${ID}`);
  assert.equal(recorded.status, 502);
  assert.equal(json(recorded)["code"], "DEPENDENCY_ERROR");
});

test("rename valid: 200 with normalized title and full session, one rename call", async () => {
  const renamedCalls: Array<{ id: string; title: string }> = [];
  const renamed = record({ title: "Renamed long title", updatedAt: T1 });
  const { deps, sessionCalls, chatCalls } = depsWith({
    sessions: fakeSessions({
      rename: async (id, title) => {
        renamedCalls.push({ id, title });
        return renamed;
      },
    }),
  });
  const longTitle = `  ${"word   ".repeat(20)}  `;
  const recorded = await invoke(
    deps,
    "PATCH",
    `/api/sessions/${ID}`,
    JSON.stringify({ title: longTitle }),
  );
  assert.equal(recorded.status, 200);
  assert.equal(recorded.headers["content-type"], "application/json");
  assert.deepEqual(json(recorded), { session: renamed });
  const expectedTitle = "word   "
    .repeat(20)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  assert.deepEqual(renamedCalls, [{ id: ID, title: expectedTitle }]);
  assert.equal(renamedCalls[0].title.length, 60);
  assert.equal(renamedCalls[0].title.includes("  "), false);
  assert.deepEqual(sessionCalls, ["rename"]);
  assert.equal(chatCalls.length, 0);
});

test("rename negatives: invalid id is 404 before body, invalid body is 400 title with zero calls", async () => {
  const { deps, sessionCalls } = depsWith({});
  for (const id of ["not-a-uuid", "11111111-1111-4111-8111-11111111111z"]) {
    const recorded = await invoke(
      deps,
      "PATCH",
      `/api/sessions/${id}`,
      JSON.stringify({ title: "ok" }),
    );
    assert.equal(recorded.status, 404, id);
    assert.deepEqual(json(recorded), {
      code: "NOT_FOUND",
      message: `session not found: ${id}`,
      exitCode: 2,
    });
  }
  for (const body of [
    JSON.stringify({ title: "" }),
    JSON.stringify({ title: "   " }),
    JSON.stringify({}),
    JSON.stringify({ title: 42 }),
    JSON.stringify({ title: null }),
    JSON.stringify({ title: "hi", extra: 1 }),
    JSON.stringify({ extra: "hi" }),
  ]) {
    const recorded = await invoke(deps, "PATCH", `/api/sessions/${ID}`, body);
    assert.equal(recorded.status, 400, body);
    assert.deepEqual(json(recorded), {
      code: "BAD_INPUT",
      message: "title: title must be a non-empty string and the only field",
      exitCode: 2,
      key: "title",
    });
  }
  for (const body of ["{not json", "[]", "null", '"text"']) {
    const recorded = await invoke(deps, "PATCH", `/api/sessions/${ID}`, body);
    assert.equal(recorded.status, 400, body);
    assert.deepEqual(json(recorded), {
      code: "BAD_INPUT",
      message: "title: request body must be a JSON object",
      exitCode: 2,
      key: "title",
    });
  }
  assert.deepEqual(sessionCalls, []);
});

test("rename unknown session: 404 NOT_FOUND exact body", async () => {
  const { deps } = depsWith({
    sessions: fakeSessions({ rename: async () => null }),
  });
  const recorded = await invoke(
    deps,
    "PATCH",
    `/api/sessions/${UNKNOWN}`,
    JSON.stringify({ title: "ok" }),
  );
  assert.equal(recorded.status, 404);
  assert.deepEqual(json(recorded), {
    code: "NOT_FOUND",
    message: `session not found: ${UNKNOWN}`,
    exitCode: 2,
  });
});

test("rename store failure maps to 502 dependency error", async () => {
  const { deps } = depsWith({
    sessions: fakeSessions({
      rename: async () => {
        throw new CliError(3, "rename store unavailable");
      },
    }),
  });
  const recorded = await invoke(
    deps,
    "PATCH",
    `/api/sessions/${ID}`,
    JSON.stringify({ title: "ok" }),
  );
  assert.equal(recorded.status, 502);
  assert.equal(json(recorded)["code"], "DEPENDENCY_ERROR");
  assert.equal(json(recorded)["exitCode"], 3);
});

test("GET /api/resources: check mode lists tagged guardrails and deletes nothing", async () => {
  const seen = { tag: "" };
  const found = [
    {
      id: "95xday5c95ho",
      arn: "arn:aws:bedrock:us-east-1:1:guardrail/95xday5c95ho",
    },
  ];
  const { deps, chatCalls, sessionCalls } = depsWith({
    guardrails: fakeGuardrail(found, seen),
  });
  const recorded = await invoke(deps, "GET", "/api/resources");
  assert.equal(recorded.status, 200);
  assert.deepEqual(json(recorded), {
    checkMode: true,
    taggedGuardrails: found,
    deleted: false,
    note: "check mode: nothing was deleted.",
  });
  assert.equal(seen.tag, "project=bedrock-guardrails-chatbot");
  assert.equal(chatCalls.length, 0);
  assert.deepEqual(sessionCalls, []);
});

test("GET /api/resources negative: guardrail lookup failure maps to 502", async () => {
  const { deps } = depsWith({
    guardrails: {
      listTagged: async () => {
        throw new CliError(3, "list-tags failed");
      },
      isVersionReady: async () => true,
    },
  });
  const recorded = await invoke(deps, "GET", "/api/resources");
  assert.equal(recorded.status, 502);
  assert.equal(json(recorded)["code"], "DEPENDENCY_ERROR");
  assert.equal(json(recorded)["exitCode"], 3);
});

test("wrong methods on sessions routes: 405 BAD_INPUT, zero port calls", async () => {
  for (const [method, url] of [
    ["PUT", "/api/sessions"],
    ["DELETE", "/api/sessions"],
    ["PATCH", "/api/sessions"],
    ["PUT", `/api/sessions/${ID}`],
    ["GET", `/api/sessions/${ID}/messages`],
    ["DELETE", `/api/sessions/${ID}/messages`],
  ] as const) {
    const { deps, chatCalls, sessionCalls } = depsWith({});
    const recorded = await invoke(deps, method, url);
    assert.equal(recorded.status, 405, `${method} ${url}`);
    assert.deepEqual(json(recorded), {
      code: "BAD_INPUT",
      message: `method ${method} not allowed for ${url}`,
      exitCode: 2,
    });
    assert.equal(chatCalls.length, 0);
    assert.equal(sessionCalls.length, 0);
  }
});

test("static route traversal: traversal, encoded dotdot and absolute paths are 404", async () => {
  const { deps } = depsWith({});
  for (const url of [
    "/../.env",
    "/%2e%2e%2fsecret",
    "/assets/../../secret",
    "/%2fetc/passwd",
  ]) {
    const recorded = await invoke(deps, "GET", url);
    assert.equal(recorded.status, 404, url);
    assert.equal(json(recorded)["code"], "NOT_FOUND", url);
  }
  const root = await invoke(deps, "GET", "/");
  assert.equal(root.status, 200);
  assert.match(String(root.headers["content-type"]), /text\/html/);
  const js = await invoke(deps, "GET", "/assets/app.js");
  assert.equal(js.status, 200);
  assert.match(String(js.headers["content-type"]), /text\/javascript/);
  const svg = await invoke(deps, "GET", "/assets/app.svg");
  assert.equal(svg.status, 200);
  assert.equal(svg.headers["content-type"], "image/svg+xml");
  const font = await invoke(deps, "GET", "/assets/font.woff2");
  assert.equal(font.headers["content-type"], "font/woff2");
  const png = await invoke(deps, "GET", "/assets/logo.png");
  assert.equal(png.headers["content-type"], "image/png");
  const unknownExt = await invoke(deps, "GET", "/assets/app.js");
  assert.equal(unknownExt.status, 200);
});

test("static missing dist: 502 DEPENDENCY_ERROR exit 3 for / and /assets/app.js", async () => {
  const missing = join(DIST.dir, "absent");
  for (const url of ["/", "/assets/app.js"]) {
    const { deps } = depsWith({ config: { webDistDir: missing } });
    const recorded = await invoke(deps, "GET", url);
    assert.equal(recorded.status, 502, url);
    assert.equal(json(recorded)["code"], "DEPENDENCY_ERROR", url);
    assert.equal(json(recorded)["exitCode"], 3, url);
    assert.match(
      String(json(recorded)["message"]),
      /static asset unavailable: /,
    );
  }
});

test("startup unwritable DB dir: main returns exit 3 with CliError message, no server", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bad-db-"));
  const blocker = join(dir, "blocker");
  writeFileSync(blocker, "not a directory");
  const previousDb = process.env["SESSION_DB_PATH"];
  const previousError = console.error;
  const errors: string[] = [];
  try {
    process.env["SESSION_DB_PATH"] = join(blocker, "sessions.db");
    console.error = (message: unknown) => {
      errors.push(String(message));
    };
    const code = await main({ lifecycle: fakeLifecycle() });
    assert.equal(code, 3);
    assert.ok(
      errors.some((line) => line.includes("session store unavailable")),
    );
    assert.ok(errors.some((line) => line.includes("sessions.db")));
  } finally {
    console.error = previousError;
    if (previousDb === undefined) {
      delete process.env["SESSION_DB_PATH"];
    } else {
      process.env["SESSION_DB_PATH"] = previousDb;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
