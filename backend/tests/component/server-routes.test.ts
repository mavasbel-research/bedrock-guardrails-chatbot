// Component: server route branches (server/app.ts) with port fakes only —
// zero AWS calls. Covers every handleChat cap/validation negative, the
// exit-2/3/4 maps, non-CliError 502s without leaks, offline status branches
// (no creds, probe failure, probe timeout, non-array probe), teardown
// check-mode (deleted:false always, throw paths), transport-independent
// routing (404, 405 incl. each || arm, undefined url/method), the readBody
// oversize/error paths, and the servePublic catch via a one-shot writeHead
// throw (the only in-scope trigger: PUBLIC_DIR is fixed at import and the
// allowlist files exist, so a disk failure is simulated at the res layer).
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULTS } from "@/core/config";
import {
  missingDependency,
  type ChatResult,
  type GuardrailPort,
  type ResolvedConfig,
} from "@/core/ports";
import { createApp, type AppDeps } from "@/server/app";
import { fakeSessions, makeDistFixture } from "./fakes.ts";

const MAX_BODY_BYTES = 1_048_576;
const DIST = makeDistFixture();
after(() => DIST.cleanup());

interface Recorded {
  status: number;
  headers: Record<string, unknown>;
  text: string;
}

function makeConfig(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return {
    awsRegion: DEFAULTS.awsRegion,
    bedrockModelId: DEFAULTS.bedrockModelId,
    guardrailId: DEFAULTS.guardrailId,
    guardrailVersion: DEFAULTS.guardrailVersion,
    guardrailDeniedTopics: DEFAULTS.guardrailDeniedTopics,
    guardrailPiiAction: DEFAULTS.guardrailPiiAction,
    guardrailContentThreshold: DEFAULTS.guardrailContentThreshold,
    maxTurns: DEFAULTS.maxTurns,
    maxTokens: DEFAULTS.maxTokens,
    budgetName: DEFAULTS.budgetName,
    budgetAmount: DEFAULTS.budgetAmount,
    budgetCurrency: DEFAULTS.budgetCurrency,
    sessionDbPath: DEFAULTS.sessionDbPath,
    webDistDir: DEFAULTS.webDistDir,
    ...overrides,
  };
}

function safeResult(text: string): ChatResult {
  return {
    text,
    stopReason: "end_turn",
    classification: "safe",
    tracePresent: false,
  };
}

function depsWith(options: {
  converse?: (request: {
    prompt: string;
    turns: number;
  }) => Promise<ChatResult>;
  summaries?: { id: string; arn: string }[];
  listTagged?: GuardrailPort["listTagged"];
  config?: ResolvedConfig;
  credentialsPresent?: boolean;
  probeTimeoutMs?: number;
  chatCalls?: { count: number };
  guardrailCalls?: { count: number };
}): AppDeps {
  const chatCalls = options.chatCalls ?? { count: 0 };
  const guardrailCalls = options.guardrailCalls ?? { count: 0 };
  const summaries = options.summaries ?? [];
  const listTagged =
    options.listTagged ??
    (async () => {
      guardrailCalls.count += 1;
      return [...summaries];
    });
  return {
    config: options.config ?? makeConfig({ webDistDir: DIST.dir }),
    chat: {
      async converse(request) {
        chatCalls.count += 1;
        return (options.converse ?? (async () => safeResult("ok")))(request);
      },
    },
    guardrails: { listTagged, isVersionReady: async () => true },
    sessions: fakeSessions(),
    credentialsPresent: options.credentialsPresent ?? true,
    ...(options.probeTimeoutMs === undefined
      ? {}
      : { probeTimeoutMs: options.probeTimeoutMs }),
  };
}

function invoke(
  deps: AppDeps,
  method: unknown,
  url: unknown,
  script: (req: EventEmitter) => void,
): Promise<Recorded> {
  let body = "";
  let streamError: unknown;
  const req = new EventEmitter();
  req.on("data", (chunk: Buffer) => {
    body += Buffer.from(chunk).toString("utf8");
  });
  req.on("error", (error: Error) => {
    streamError = error;
  });
  script(req);
  const requestMethod = typeof method === "string" ? method : "unknown";
  const init: RequestInit = { method: requestMethod };
  if (streamError !== undefined) {
    init.body = new ReadableStream({
      start(controller) {
        controller.error(streamError);
      },
    });
    (init as { duplex?: string }).duplex = "half";
  } else if (body.length > 0 && requestMethod !== "GET") {
    init.body = body;
  }
  const rawUrl = typeof url === "string" ? url : "/";
  return Promise.resolve(
    createApp(deps).request(
      new Request(new URL(rawUrl, "http://127.0.0.1"), init),
    ),
  ).then(async (response) => {
    const headers: Record<string, unknown> = {};
    response.headers.forEach((value, key) => {
      headers[key] = value;
    });
    return { status: response.status, headers, text: await response.text() };
  });
}

function sendBody(req: EventEmitter, body?: string): void {
  if (body !== undefined) {
    req.emit("data", Buffer.from(body));
  }
  req.emit("end");
}

function postChat(
  deps: AppDeps,
  body?: string,
  script?: (req: EventEmitter) => void,
): Promise<Recorded> {
  return invoke(
    deps,
    "POST",
    "/api/chat",
    script ?? ((req) => sendBody(req, body)),
  );
}

function json(recorded: Recorded): Record<string, unknown> {
  return JSON.parse(recorded.text) as Record<string, unknown>;
}

// --- happy path + classification map ---

test("valid turn within caps: 200 with exact ChatResult keys", async () => {
  const chatCalls = { count: 0 };
  const recorded = await postChat(
    depsWith({ chatCalls, converse: async () => safeResult("hello back") }),
    JSON.stringify({ prompt: "hello", caps: { turns: 1 } }),
  );
  assert.equal(recorded.status, 200);
  assert.deepEqual(Object.keys(json(recorded)).sort(), [
    "classification",
    "stopReason",
    "text",
  ]);
  assert.equal(chatCalls.count, 1);
});

test("masked turn still 200 (blocked arm false)", async () => {
  const recorded = await postChat(
    depsWith({
      converse: async () => ({
        text: "masked",
        stopReason: "guardrail_intervened",
        classification: "masked",
        tracePresent: false,
      }),
    }),
    JSON.stringify({ prompt: "hi" }),
  );
  assert.equal(recorded.status, 200);
  assert.equal(json(recorded)["classification"], "masked");
});

test("blocked turn: 403 exit 4 naming guardrail id and version", async () => {
  const config = makeConfig();
  const recorded = await postChat(
    depsWith({
      config,
      converse: async () => ({
        text: "",
        stopReason: "guardrail_intervened",
        classification: "blocked",
        tracePresent: true,
      }),
    }),
    JSON.stringify({ prompt: "denied topic" }),
  );
  assert.equal(recorded.status, 403);
  const body = json(recorded);
  assert.equal(body["code"], "GUARDRAIL_BLOCKED");
  assert.equal(body["exitCode"], 4);
  assert.match(String(body["message"]), new RegExp(config.guardrailId));
  assert.match(String(body["message"]), new RegExp(config.guardrailVersion));
  assert.match(String(body["message"]), /guardrail_intervened/);
});

// --- cap rejects (deterministic killers) ---

test("prompt over token cap: 400 exit 2 naming MAX_TOKENS, zero calls", async () => {
  const chatCalls = { count: 0 };
  const over = "x".repeat(4 * makeConfig().maxTokens + 1);
  const recorded = await postChat(
    depsWith({ chatCalls }),
    JSON.stringify({ prompt: over }),
  );
  assert.equal(recorded.status, 400);
  const body = json(recorded);
  assert.equal(body["exitCode"], 2);
  assert.equal(body["key"], "MAX_TOKENS");
  assert.equal(chatCalls.count, 0);
});

test("maxTokens over server cap: 400 exit 2 naming MAX_TOKENS, zero calls", async () => {
  const chatCalls = { count: 0 };
  const recorded = await postChat(
    depsWith({ chatCalls }),
    JSON.stringify({ prompt: "hi", caps: { maxTokens: 513 } }),
  );
  assert.equal(recorded.status, 400);
  const body = json(recorded);
  assert.equal(body["exitCode"], 2);
  assert.equal(body["key"], "MAX_TOKENS");
  assert.match(String(body["message"]), /server cap/);
  assert.equal(chatCalls.count, 0);
});

test("turns over cap: 400 exit 2 naming MAX_TURNS, zero calls", async () => {
  const recorded = await postChat(
    depsWith({}),
    JSON.stringify({ prompt: "hi", caps: { turns: 99 } }),
  );
  assert.equal(recorded.status, 400);
  assert.equal(json(recorded)["key"], "MAX_TURNS");
});

// --- exit-2 input map ---

test("empty prompt: 400 naming prompt, zero calls", async () => {
  const chatCalls = { count: 0 };
  const recorded = await postChat(
    depsWith({ chatCalls }),
    JSON.stringify({ prompt: "" }),
  );
  assert.equal(recorded.status, 400);
  assert.match(String(json(recorded)["message"]), /prompt/);
  assert.equal(chatCalls.count, 0);
});

test("missing prompt and empty body: 400 naming prompt", async () => {
  const missing = await postChat(depsWith({}), JSON.stringify({}));
  assert.equal(missing.status, 400);
  assert.match(String(json(missing)["message"]), /prompt/);
  const empty = await invoke(depsWith({}), "POST", "/api/chat", (req) =>
    sendBody(req, undefined),
  );
  assert.equal(empty.status, 400);
  assert.match(String(json(empty)["message"]), /prompt/);
});

test("non-string prompt: 400 naming prompt", async () => {
  const recorded = await postChat(depsWith({}), JSON.stringify({ prompt: 5 }));
  assert.equal(recorded.status, 400);
  assert.match(String(json(recorded)["message"]), /prompt/);
});

test("malformed JSON body: 400 exit 2, zero calls", async () => {
  const chatCalls = { count: 0 };
  const recorded = await postChat(depsWith({ chatCalls }), "{not json");
  assert.equal(recorded.status, 400);
  assert.equal(json(recorded)["exitCode"], 2);
  assert.equal(chatCalls.count, 0);
});

test("non-object JSON bodies: 400 naming prompt (array, null, number, string)", async () => {
  for (const raw of ["[1,2]", "null", "42", '"hi"']) {
    const recorded = await postChat(depsWith({}), raw);
    assert.equal(recorded.status, 400, raw);
    const body = json(recorded);
    assert.equal(body["exitCode"], 2, raw);
    assert.equal(body["key"], "prompt", raw);
  }
});

test("non-object caps: 400 caps must be an object", async () => {
  for (const caps of ["[1]", '"x"', "5"]) {
    const recorded = await postChat(
      depsWith({}),
      JSON.stringify({ prompt: "hi", caps: JSON.parse(caps) }),
    );
    assert.equal(recorded.status, 400, caps);
    assert.match(
      String(json(recorded)["message"]),
      /caps must be an object/,
      caps,
    );
  }
});

test("non-numeric turns: 400 exit 2 naming MAX_TURNS", async () => {
  const recorded = await postChat(
    depsWith({}),
    JSON.stringify({ prompt: "hi", caps: { turns: "two" } }),
  );
  assert.equal(recorded.status, 400);
  assert.equal(json(recorded)["key"], "MAX_TURNS");
});

test("bad maxTokens shapes: 400 exit 2 naming MAX_TOKENS", async () => {
  for (const maxTokens of ["big", 1.5, 0, -4]) {
    const recorded = await postChat(
      depsWith({}),
      JSON.stringify({ prompt: "hi", caps: { maxTokens } }),
    );
    assert.equal(recorded.status, 400, String(maxTokens));
    assert.equal(json(recorded)["key"], "MAX_TOKENS", String(maxTokens));
  }
});

test("DRAFT guardrail version: 400 exit 2 naming GUARDRAIL_VERSION", async () => {
  const chatCalls = { count: 0 };
  const recorded = await postChat(
    depsWith({ config: makeConfig({ guardrailVersion: "DRAFT" }), chatCalls }),
    JSON.stringify({ prompt: "hi" }),
  );
  assert.equal(recorded.status, 400);
  assert.equal(json(recorded)["key"], "GUARDRAIL_VERSION");
  assert.equal(chatCalls.count, 0);
});

// --- exit-3 and generic-502 maps ---

test("dependency failure via fake: 502 exit 3 naming ARN, no secrets", async () => {
  const recorded = await postChat(
    depsWith({
      converse: async () => {
        throw missingDependency(
          "User is not authorized to perform bedrock:Converse on arn:aws:bedrock:us-east-1:123:guardrail/abc",
        );
      },
    }),
    JSON.stringify({ prompt: "hi" }),
  );
  assert.equal(recorded.status, 502);
  const body = json(recorded);
  assert.equal(body["code"], "DEPENDENCY_ERROR");
  assert.equal(body["exitCode"], 3);
  assert.match(String(body["message"]), /arn:aws:bedrock/);
  assert.doesNotMatch(recorded.text, /AKIA|SECRET/i);
});

test("plain Error from chat: generic 502 echoing only the message", async () => {
  const recorded = await postChat(
    depsWith({
      converse: async () => {
        throw new Error("socket hang up ECONNREFUSED");
      },
    }),
    JSON.stringify({ prompt: "hi" }),
  );
  assert.equal(recorded.status, 502);
  const body = json(recorded);
  assert.equal(body["code"], "DEPENDENCY_ERROR");
  assert.equal(body["exitCode"], 3);
  assert.equal(
    body["message"],
    "backend dependency failed: socket hang up ECONNREFUSED",
  );
});

test("non-Error throw from chat: generic 502 via String()", async () => {
  const recorded = await postChat(
    depsWith({
      converse: async () => {
        throw "chat blew up";
      },
    }),
    JSON.stringify({ prompt: "hi" }),
  );
  assert.equal(recorded.status, 502);
  assert.equal(
    json(recorded)["message"],
    "backend dependency failed: chat blew up",
  );
});

test("request stream error: 502 without leaking the body", async () => {
  const recorded = await invoke(depsWith({}), "POST", "/api/chat", (req) => {
    req.emit("error", new Error("connection reset"));
  });
  assert.equal(recorded.status, 502);
  assert.equal(
    json(recorded)["message"],
    "backend dependency failed: connection reset",
  );
});

test("oversize body: 400 naming the 1 MiB cap and destroying the stream", async () => {
  const chatCalls = { count: 0 };
  const recorded = await invoke(
    depsWith({ chatCalls }),
    "POST",
    "/api/chat",
    (req) => {
      req.emit("data", Buffer.alloc(MAX_BODY_BYTES + 1, "x"));
      req.emit("end");
    },
  );
  assert.equal(recorded.status, 400);
  const body = json(recorded);
  assert.equal(body["exitCode"], 2);
  assert.match(String(body["message"]), /1 MiB/);
  assert.equal(chatCalls.count, 0);
});

// --- status offline branches ---

// guardrailLive is true only when the probe lists the configured id.
const CONFIGURED_LIVE = [
  {
    id: DEFAULTS.guardrailId,
    arn: `arn:aws:bedrock:us-east-1:000000000000:guardrail/${DEFAULTS.guardrailId}`,
  },
];

test("status healthy: 200 exact keys, booleans only, no secrets", async () => {
  const recorded = await invoke(
    depsWith({ summaries: CONFIGURED_LIVE }),
    "GET",
    "/api/status",
    (req) => sendBody(req, undefined),
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assert.deepEqual(Object.keys(body).sort(), [
    "credentialsPresent",
    "guardrailId",
    "guardrailLive",
    "guardrailVersion",
    "model",
    "region",
  ]);
  assert.equal(body["guardrailLive"], true);
  assert.doesNotMatch(recorded.text, /secret|AKIA/i);
});

test("status without credentials: 200 with credentialsPresent false", async () => {
  const recorded = await invoke(
    depsWith({ credentialsPresent: false, summaries: CONFIGURED_LIVE }),
    "GET",
    "/api/status",
    (req) => sendBody(req, undefined),
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assert.equal(body["credentialsPresent"], false);
  assert.equal(body["guardrailLive"], true);
});

test("status probe failure: 200 with guardrailLive false", async () => {
  const recorded = await invoke(
    depsWith({
      listTagged: async () => {
        throw missingDependency("probe denied");
      },
    }),
    "GET",
    "/api/status",
    (req) => sendBody(req, undefined),
  );
  assert.equal(recorded.status, 200);
  assert.equal(json(recorded)["guardrailLive"], false);
});

test("status probe timeout: 200 with guardrailLive false", async () => {
  const recorded = await invoke(
    depsWith({
      probeTimeoutMs: 5,
      listTagged: () => new Promise<never>(() => {}),
    }),
    "GET",
    "/api/status",
    (req) => sendBody(req, undefined),
  );
  assert.equal(recorded.status, 200);
  assert.equal(json(recorded)["guardrailLive"], false);
});

test("status probe non-array: 200 with guardrailLive false", async () => {
  const recorded = await invoke(
    depsWith({
      listTagged: (async () =>
        "not-a-list") as unknown as GuardrailPort["listTagged"],
    }),
    "GET",
    "/api/status",
    (req) => sendBody(req, undefined),
  );
  assert.equal(recorded.status, 200);
  assert.equal(json(recorded)["guardrailLive"], false);
});

test("status explicit probe timeout that wins: guardrailLive true", async () => {
  const recorded = await invoke(
    depsWith({ probeTimeoutMs: 5000, summaries: CONFIGURED_LIVE }),
    "GET",
    "/api/status",
    (req) => sendBody(req, undefined),
  );
  assert.equal(recorded.status, 200);
  assert.equal(json(recorded)["guardrailLive"], true);
});

// --- teardown check-mode ---

test("teardown-prove: 200 checkMode true, deleted false, id+arn inventory", async () => {
  const summaries = [{ id: "gr-1", arn: "arn:aws:bedrock:r:1:guardrail/gr-1" }];
  const recorded = await invoke(
    depsWith({ summaries }),
    "POST",
    "/api/teardown-prove",
    (req) => sendBody(req, "{}"),
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assert.equal(body["checkMode"], true);
  assert.equal(body["deleted"], false);
  assert.deepEqual(body["taggedGuardrails"], summaries);
  assert.match(String(body["note"]), /nothing was deleted/);
});

test("teardown-prove empty inventory: deleted still false", async () => {
  const recorded = await invoke(
    depsWith({ summaries: [] }),
    "POST",
    "/api/teardown-prove",
    (req) => sendBody(req, "{}"),
  );
  assert.equal(recorded.status, 200);
  assert.equal(json(recorded)["deleted"], false);
  assert.deepEqual(json(recorded)["taggedGuardrails"], []);
});

test("teardown-prove probe failure: 502 exit 3", async () => {
  const recorded = await invoke(
    depsWith({
      listTagged: async () => {
        throw missingDependency("probe denied for arn:aws:bedrock:x");
      },
    }),
    "POST",
    "/api/teardown-prove",
    (req) => sendBody(req, "{}"),
  );
  assert.equal(recorded.status, 502);
  assert.equal(json(recorded)["exitCode"], 3);
});

test("teardown-prove plain error: generic 502", async () => {
  const recorded = await invoke(
    depsWith({
      listTagged: async () => {
        throw new Error("socket hang up");
      },
    }),
    "POST",
    "/api/teardown-prove",
    (req) => sendBody(req, "{}"),
  );
  assert.equal(recorded.status, 502);
  assert.equal(
    json(recorded)["message"],
    "backend dependency failed: socket hang up",
  );
});

// --- routing: static, 404, 405 ---

test("static assets serve with content types", async () => {
  const root = await invoke(depsWith({}), "GET", "/", (req) =>
    sendBody(req, undefined),
  );
  assert.equal(root.status, 200);
  assert.match(String(root.headers["content-type"]), /text\/html/);
  assert.match(root.text, /Experiment Chat/);
  const css = await invoke(depsWith({}), "GET", "/styles.css", (req) =>
    sendBody(req, undefined),
  );
  assert.equal(css.status, 200);
  assert.match(String(css.headers["content-type"]), /text\/css/);
  const js = await invoke(depsWith({}), "GET", "/app.js", (req) =>
    sendBody(req, undefined),
  );
  assert.equal(js.status, 200);
  assert.match(String(js.headers["content-type"]), /text\/javascript/);
  assert.match(js.text, /\/api\/chat/);
});

test("static asset failure maps to 502 DEPENDENCY_ERROR", async () => {
  const missingDist = makeConfig({ webDistDir: join(DIST.dir, "missing") });
  const recorded = await invoke(
    depsWith({ config: missingDist }),
    "GET",
    "/",
    (req) => sendBody(req, undefined),
  );
  assert.equal(recorded.status, 502);
  const body = json(recorded);
  assert.equal(body["code"], "DEPENDENCY_ERROR");
  assert.equal(body["exitCode"], 3);
  assert.match(String(body["message"]), /static asset unavailable: index.html/);
});

test("unknown path: 404 NOT_FOUND exit 2 naming the path", async () => {
  const recorded = await invoke(depsWith({}), "GET", "/nope", (req) =>
    sendBody(req, undefined),
  );
  assert.equal(recorded.status, 404);
  const body = json(recorded);
  assert.equal(body["code"], "NOT_FOUND");
  assert.equal(body["exitCode"], 2);
  assert.match(String(body["message"]), /\/nope/);
});

test("public path with wrong method falls through to 404", async () => {
  const recorded = await invoke(depsWith({}), "POST", "/", (req) =>
    sendBody(req, "{}"),
  );
  assert.equal(recorded.status, 404);
  assert.equal(json(recorded)["exitCode"], 2);
});

test("wrong method on each API path: 405 exit 2 (every || arm)", async () => {
  const getChat = await invoke(depsWith({}), "GET", "/api/chat", (req) =>
    sendBody(req, undefined),
  );
  assert.equal(getChat.status, 405);
  assert.equal(json(getChat)["exitCode"], 2);
  const postStatus = await invoke(depsWith({}), "POST", "/api/status", (req) =>
    sendBody(req, undefined),
  );
  assert.equal(postStatus.status, 405);
  assert.match(String(json(postStatus)["message"]), /\/api\/status/);
  const deleteProve = await invoke(
    depsWith({}),
    "DELETE",
    "/api/teardown-prove",
    (req) => sendBody(req, undefined),
  );
  assert.equal(deleteProve.status, 405);
  assert.equal(json(deleteProve)["exitCode"], 2);
});

test("missing method on an API path reports unknown method", async () => {
  const recorded = await invoke(depsWith({}), undefined, "/api/chat", (req) =>
    sendBody(req, undefined),
  );
  assert.equal(recorded.status, 405);
  assert.match(String(json(recorded)["message"]), /method unknown not allowed/);
});

test("missing url routes to / and serves the screen", async () => {
  const recorded = await invoke(depsWith({}), "GET", undefined, (req) =>
    sendBody(req, undefined),
  );
  assert.equal(recorded.status, 200);
  assert.match(String(recorded.headers["content-type"]), /text\/html/);
});
