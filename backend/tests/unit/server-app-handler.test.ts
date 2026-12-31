// Unit: every createHandler branch (server/app.ts) in process, with port
// fakes and a fake request/response pair. No network, no AWS. Covers the
// chat validation and cap negatives (UC5), the blocked 403 map (UC2), the
// masked 200 (UC3), offline status branches (UC6), teardown check mode
// (UC4), routing (404/405, missing url/method), readBody oversize/error,
// and the static-asset catch via a one-shot writeHead failure.
import { EventEmitter } from "node:events";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

import { createBedrockChatAdapter } from "@/adapters/bedrock_chat";
import { DEFAULTS } from "@/core/config";
import {
  missingDependency,
  type ChatResult,
  type GuardrailPort,
  type ResolvedConfig,
  type SessionPort,
} from "@/core/ports";
import { createApp, type AppDeps } from "@/server/app";

const MAX_BODY_BYTES = 1_048_576;
const DIST = mkdtempSync(join(tmpdir(), "unit-web-dist-"));
for (const [relative, content] of [
  ["index.html", "<!doctype html><h1>Experiment Chat</h1>"],
  ["styles.css", "body { color: white; }"],
  ["app.js", "fetch('/api/chat');"],
]) {
  const target = join(DIST, relative);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}
after(() => rmSync(DIST, { recursive: true, force: true }));

function unusedSessionPort(): SessionPort {
  const fail = async (): Promise<never> => {
    throw new Error("unexpected SessionPort call");
  };
  return {
    create: fail,
    list: fail,
    get: fail,
    appendTurn: fail,
    rename: fail,
    delete: fail,
  };
}

interface Reply {
  status: number;
  headers: Record<string, unknown>;
  text: string;
}

function config(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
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
    webDistDir: DIST,
    ...overrides,
  };
}

function result(
  classification: ChatResult["classification"],
  stopReason = "end_turn",
): ChatResult {
  return { text: "ok", stopReason, classification, tracePresent: false };
}

interface Calls {
  chat: { prompt: string; turns: number; maxTokens: number }[];
  guardrail: number;
}

function deps(
  options: {
    converse?: () => Promise<ChatResult>;
    listTagged?: GuardrailPort["listTagged"];
    versionReady?: GuardrailPort["isVersionReady"];
    config?: ResolvedConfig;
    credentialsPresent?: boolean;
    probeTimeoutMs?: number;
    lifecycle?: AppDeps["lifecycle"];
  } = {},
  calls: Calls = { chat: [], guardrail: 0 },
): AppDeps {
  return {
    config: options.config ?? config(),
    chat: {
      async converse(request, effective) {
        calls.chat.push({ ...request, maxTokens: effective.maxTokens });
        return (options.converse ?? (async () => result("safe")))();
      },
    },
    guardrails: {
      listTagged:
        options.listTagged ??
        (async () => {
          calls.guardrail += 1;
          return [];
        }),
      isVersionReady: options.versionReady ?? (async () => true),
    },
    sessions: unusedSessionPort(),
    credentialsPresent: options.credentialsPresent ?? true,
    ...(options.probeTimeoutMs === undefined
      ? {}
      : { probeTimeoutMs: options.probeTimeoutMs }),
    ...(options.lifecycle === undefined
      ? {}
      : { lifecycle: options.lifecycle }),
  };
}

function invoke(
  appDeps: AppDeps,
  method: string | undefined,
  url: string | undefined,
  script: (req: EventEmitter) => void = (req) => req.emit("end"),
): Promise<Reply> {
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
  const requestMethod = method ?? "unknown";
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
  return Promise.resolve(
    createApp(appDeps).request(
      new Request(new URL(url ?? "/", "http://127.0.0.1"), init),
    ),
  ).then(async (response) => {
    const headers: Record<string, unknown> = {};
    response.headers.forEach((value, key) => {
      headers[key] = value;
    });
    return { status: response.status, headers, text: await response.text() };
  });
}

function chat(appDeps: AppDeps, body?: string): Promise<Reply> {
  return invoke(appDeps, "POST", "/api/chat", (req) => {
    if (body !== undefined) {
      req.emit("data", Buffer.from(body));
    }
    req.emit("end");
  });
}

function json(reply: Reply): Record<string, unknown> {
  return JSON.parse(reply.text) as Record<string, unknown>;
}

function assertBadInput(reply: Reply, key: string, fragment?: string): void {
  assert.equal(reply.status, 400);
  const body = json(reply);
  assert.equal(body["code"], "BAD_INPUT");
  assert.equal(body["exitCode"], 2);
  assert.equal(body["key"], key);
  if (fragment !== undefined) {
    assert.ok(
      String(body["message"]).includes(fragment),
      body["message"] as string,
    );
  }
}

// --- chat: positives and the classification map ---

test("UC1 unit: safe turn is 200 with exact ChatResult keys and defaults", async () => {
  const calls: Calls = { chat: [], guardrail: 0 };
  const reply = await chat(deps({}, calls), JSON.stringify({ prompt: "Hi" }));
  assert.equal(reply.status, 200);
  assert.equal(reply.headers["content-type"], "application/json");
  assert.equal(
    reply.headers["content-length"],
    String(Buffer.byteLength(reply.text)),
  );
  assert.deepEqual(json(reply), {
    text: "ok",
    stopReason: "end_turn",
    classification: "safe",
  });
  assert.deepEqual(calls.chat, [{ prompt: "Hi", turns: 1, maxTokens: 512 }]);
});

test("UC5 unit: maxTokens exactly at the server cap and explicit turns pass", async () => {
  const calls: Calls = { chat: [], guardrail: 0 };
  const reply = await chat(
    deps({}, calls),
    JSON.stringify({ prompt: "Hi", caps: { turns: 3, maxTokens: 512 } }),
  );
  assert.equal(reply.status, 200);
  assert.deepEqual(calls.chat, [{ prompt: "Hi", turns: 3, maxTokens: 512 }]);
});

test("UC5 unit: a smaller maxTokens is forwarded as the effective cap", async () => {
  const calls: Calls = { chat: [], guardrail: 0 };
  const reply = await chat(
    deps({}, calls),
    JSON.stringify({ prompt: "Hi", caps: { maxTokens: 1 } }),
  );
  assert.equal(reply.status, 200);
  assert.equal(calls.chat[0]?.maxTokens, 1);
});

test("UC3 unit: masked turn stays 200 with classification masked", async () => {
  const reply = await chat(
    deps({ converse: async () => result("masked", "guardrail_intervened") }),
    JSON.stringify({ prompt: "Hi" }),
  );
  assert.equal(reply.status, 200);
  assert.equal(json(reply)["classification"], "masked");
});

test("UC2 unit: blocked turn is 403 exit 4 naming guardrail id and version", async () => {
  const reply = await chat(
    deps({ converse: async () => result("blocked", "guardrail_intervened") }),
    JSON.stringify({ prompt: "Hi" }),
  );
  assert.equal(reply.status, 403);
  assert.deepEqual(json(reply), {
    code: "GUARDRAIL_BLOCKED",
    message:
      "guardrail 95xday5c95ho version 1 intervened " +
      "(stopReason=guardrail_intervened)",
    exitCode: 4,
  });
});

test("UC3 negative unit: intervened text with raw PII and no placeholder is never shown", async () => {
  const appDeps: AppDeps = {
    ...deps(),
    chat: createBedrockChatAdapter({
      send: async () => ({
        stopReason: "guardrail_intervened",
        output: {
          message: { content: [{ text: "Contact jane@example.com" }] },
        },
      }),
    }),
  };
  const reply = await chat(appDeps, JSON.stringify({ prompt: "Hi" }));
  assert.equal(reply.status, 403);
  assert.equal(json(reply)["code"], "GUARDRAIL_BLOCKED");
  assert.ok(!reply.text.includes("jane@example.com"));
});

// --- chat: negatives (zero chat calls each) ---

test("UC5 unit: over-cap requests are 400 naming the cap key, zero calls", async () => {
  const cases: [string, string, string][] = [
    [JSON.stringify({ prompt: "x".repeat(4 * 512 + 1) }), "MAX_TOKENS", ""],
    [
      JSON.stringify({ prompt: "Hi", caps: { maxTokens: 513 } }),
      "MAX_TOKENS",
      "requested 513 exceeds server cap of 512",
    ],
    [JSON.stringify({ prompt: "Hi", caps: { turns: 4 } }), "MAX_TURNS", ""],
  ];
  for (const [body, key, fragment] of cases) {
    const calls: Calls = { chat: [], guardrail: 0 };
    assertBadInput(await chat(deps({}, calls), body), key, fragment);
    assert.equal(calls.chat.length, 0);
  }
});

test("UC6 unit: malformed and non-object bodies are 400 naming prompt", async () => {
  for (const body of ["{not json", "[]", "null", "42", '"text"']) {
    const calls: Calls = { chat: [], guardrail: 0 };
    assertBadInput(
      await chat(deps({}, calls), body),
      "prompt",
      "request body must be a JSON object",
    );
    assert.equal(calls.chat.length, 0);
  }
});

test("UC6 unit: missing, empty or non-string prompt is 400 naming prompt", async () => {
  for (const body of [undefined, "", "{}", '{"prompt":""}', '{"prompt":7}']) {
    assertBadInput(
      await chat(deps(), body),
      "prompt",
      "prompt must be a non-empty string",
    );
  }
});

test("UC6 unit: non-object caps are 400 caps must be an object", async () => {
  for (const caps of ["5", "null", "[]"]) {
    assertBadInput(
      await chat(deps(), `{"prompt":"Hi","caps":${caps}}`),
      "prompt",
      "caps must be an object",
    );
  }
});

test("UC5 unit: non-numeric turns is 400 naming MAX_TURNS", async () => {
  assertBadInput(
    await chat(deps(), JSON.stringify({ prompt: "Hi", caps: { turns: "2" } })),
    "MAX_TURNS",
    'turns must be a positive integer, got "2"',
  );
});

test("UC5 unit: bad maxTokens shapes are 400 naming MAX_TOKENS", async () => {
  for (const [value, shown] of [
    ['"64"', '"64"'],
    ["1.5", '"1.5"'],
    ["0", '"0"'],
    ["-1", '"-1"'],
  ]) {
    assertBadInput(
      await chat(deps(), `{"prompt":"Hi","caps":{"maxTokens":${value}}}`),
      "MAX_TOKENS",
      `maxTokens must be a positive integer, got ${shown}`,
    );
  }
});

test("UC1 unit: unpinned guardrail version is 400 naming GUARDRAIL_VERSION", async () => {
  const calls: Calls = { chat: [], guardrail: 0 };
  assertBadInput(
    await chat(
      deps({ config: config({ guardrailVersion: "DRAFT" }) }, calls),
      JSON.stringify({ prompt: "Hi" }),
    ),
    "GUARDRAIL_VERSION",
    'got "DRAFT"',
  );
  assert.equal(calls.chat.length, 0);
});

test("UC1 unit: dependency failures map to 502 exit 3", async () => {
  const cliFailure = await chat(
    deps({
      converse: async () => {
        throw missingDependency("missing dependency x");
      },
    }),
    JSON.stringify({ prompt: "Hi" }),
  );
  assert.equal(cliFailure.status, 502);
  assert.deepEqual(json(cliFailure), {
    code: "DEPENDENCY_ERROR",
    message: "missing dependency x",
    exitCode: 3,
  });
  const plain = await chat(
    deps({
      converse: async () => {
        throw new Error("socket hang up");
      },
    }),
    JSON.stringify({ prompt: "Hi" }),
  );
  assert.equal(plain.status, 502);
  assert.equal(
    json(plain)["message"],
    "backend dependency failed: socket hang up",
  );
});

test("UC6 unit: request stream error maps to 502", async () => {
  const reply = await invoke(deps(), "POST", "/api/chat", (req) => {
    req.emit("error", new Error("stream broke"));
  });
  assert.equal(reply.status, 502);
  assert.equal(
    json(reply)["message"],
    "backend dependency failed: stream broke",
  );
});

test("UC6 unit: a body of exactly 1 MiB is read; one byte more is rejected", async () => {
  const prompt = "x".repeat(MAX_BODY_BYTES - '{"prompt":""}'.length);
  const exact = JSON.stringify({ prompt });
  assert.equal(Buffer.byteLength(exact), MAX_BODY_BYTES);
  const accepted = await chat(deps(), exact);
  assertBadInput(accepted, "MAX_TOKENS");
  const oversize = await invoke(deps(), "POST", "/api/chat", (req) => {
    req.emit("data", Buffer.from(exact));
    req.emit("data", Buffer.from("x"));
    req.emit("data", Buffer.from("y"));
    req.emit("end");
  });
  assertBadInput(oversize, "prompt", "request body exceeds 1 MiB");
});

// --- status (UC6 offline indicators) ---

// guardrailLive is true only when the probe lists the configured id.
function listing(ids: string[], calls?: Calls): GuardrailPort["listTagged"] {
  return async () => {
    if (calls !== undefined) {
      calls.guardrail += 1;
    }
    return ids.map((id) => ({
      id,
      arn: `arn:aws:bedrock:us-east-1:0:guardrail/${id}`,
    }));
  };
}

test("UC6 unit: status reports booleans, ids and region only", async () => {
  const calls: Calls = { chat: [], guardrail: 0 };
  const reply = await invoke(
    deps({ listTagged: listing(["other", "95xday5c95ho"], calls) }),
    "GET",
    "/api/status",
  );
  assert.equal(reply.status, 200);
  assert.deepEqual(json(reply), {
    credentialsPresent: true,
    guardrailLive: true,
    model: "amazon.nova-micro-v1:0",
    guardrailId: "95xday5c95ho",
    guardrailVersion: "1",
    region: "us-east-1",
  });
  assert.equal(calls.guardrail, 1);
});

test("UC6 unit: status without credentials reports credentialsPresent false", async () => {
  const reply = await invoke(
    deps({ credentialsPresent: false }),
    "GET",
    "/api/status",
  );
  assert.equal(json(reply)["credentialsPresent"], false);
});

test("UC6 unit: failing, non-array or slow probes report guardrailLive false", async () => {
  const probes: GuardrailPort["listTagged"][] = [
    async () => {
      throw new Error("denied");
    },
    async () => "not-a-list" as never,
    () => new Promise(() => undefined),
  ];
  for (const listTagged of probes) {
    const reply = await invoke(
      deps({ listTagged, probeTimeoutMs: 5 }),
      "GET",
      "/api/status",
    );
    assert.equal(reply.status, 200);
    assert.equal(json(reply)["guardrailLive"], false);
  }
});

test("UC6 unit: a probe that beats an explicit timeout reports guardrailLive true", async () => {
  const reply = await invoke(
    deps({ probeTimeoutMs: 1000, listTagged: listing(["95xday5c95ho"]) }),
    "GET",
    "/api/status",
  );
  assert.equal(json(reply)["guardrailLive"], true);
});

test("UC6 negative unit: an empty or other-id listing reports guardrailLive false", async () => {
  for (const ids of [[], ["zzzzzzzzzzzz"], ["udchdjzodjj"]]) {
    const reply = await invoke(
      deps({ listTagged: listing(ids) }),
      "GET",
      "/api/status",
    );
    assert.equal(reply.status, 200);
    assert.equal(json(reply)["guardrailLive"], false, JSON.stringify(ids));
  }
});

// --- teardown-prove (UC4 check mode) ---

test("UC4 unit: teardown-prove is check mode, deleted false, id+arn only", async () => {
  const reply = await invoke(
    deps({
      listTagged: async () => [
        { id: "g1", arn: "arn:g1", extra: "x" } as never,
      ],
    }),
    "POST",
    "/api/teardown-prove",
  );
  assert.equal(reply.status, 200);
  assert.deepEqual(json(reply), {
    checkMode: true,
    taggedGuardrails: [{ id: "g1", arn: "arn:g1" }],
    deleted: false,
    note: "check mode: nothing was deleted.",
  });
});

test("UC4 unit: teardown-prove with lifecycle deletes resources", async () => {
  const reply = await invoke(
    deps({
      lifecycle: {
        ensure: async () => ({
          guardrailId: "g1",
          createdGuardrail: false,
          createdBudget: false,
        }),
        destroy: async () => ({
          taggedGuardrails: [{ id: "g1", arn: "arn:g1" }],
          deletedGuardrails: 1,
          deletedBudget: true,
        }),
      },
    }),
    "POST",
    "/api/teardown-prove",
  );
  assert.equal(reply.status, 200);
  assert.deepEqual(json(reply), {
    checkMode: false,
    taggedGuardrails: [{ id: "g1", arn: "arn:g1" }],
    deleted: true,
    deletedGuardrails: 1,
    deletedBudget: true,
    note: "teardown complete: deleted 1 guardrail(s) and budget yes.",
  });
});

test("UC4 unit: teardown-prove failure maps to 502 exit 3", async () => {
  const reply = await invoke(
    deps({
      listTagged: async () => {
        throw new Error("list failed");
      },
    }),
    "POST",
    "/api/teardown-prove",
  );
  assert.equal(reply.status, 502);
  assert.equal(json(reply)["exitCode"], 3);
});

// --- routing and static assets ---

test("routing unit: wrong method on each API path is 405 naming the method", async () => {
  for (const [method, url] of [
    ["GET", "/api/chat"],
    ["POST", "/api/status"],
    ["GET", "/api/teardown-prove"],
    [undefined, "/api/chat"],
  ] as const) {
    const reply = await invoke(deps(), method, url);
    assert.equal(reply.status, 405);
    assert.deepEqual(json(reply), {
      code: "BAD_INPUT",
      message: `method ${method ?? "unknown"} not allowed for ${url}`,
      exitCode: 2,
    });
  }
});

test("routing unit: unknown paths and wrong-method public paths are 404", async () => {
  for (const [method, url] of [
    ["GET", "/nope"],
    ["POST", "/"],
  ] as const) {
    const reply = await invoke(deps(), method, url);
    assert.equal(reply.status, 404);
    assert.deepEqual(json(reply), {
      code: "NOT_FOUND",
      message: `unknown path ${url}`,
      exitCode: 2,
    });
  }
});

test("static unit: public files serve with their content types", async () => {
  for (const [url, type] of [
    [undefined, "text/html; charset=utf-8"],
    ["/index.html", "text/html; charset=utf-8"],
    ["/styles.css", "text/css; charset=utf-8"],
    ["/app.js", "text/javascript; charset=utf-8"],
  ] as const) {
    const reply = await invoke(deps(), "GET", url);
    assert.equal(reply.status, 200);
    assert.equal(reply.headers["content-type"], type);
    assert.equal(
      reply.headers["content-length"],
      String(Buffer.byteLength(reply.text)),
    );
    assert.ok(reply.text.length > 0);
  }
});

test("static unit: an asset failure maps to 502 naming the file", async () => {
  const missing = join(DIST, "no-such-dist");
  const reply = await invoke(
    deps({ config: config({ webDistDir: missing }) }),
    "GET",
    "/styles.css",
  );
  assert.equal(reply.status, 502);
  assert.deepEqual(json(reply), {
    code: "DEPENDENCY_ERROR",
    message: "static asset unavailable: styles.css",
    exitCode: 3,
  });
});

test("static unit: a missing index in an existing dist maps to 502", async () => {
  const emptyDist = mkdtempSync(join(tmpdir(), "unit-empty-dist-"));
  try {
    const reply = await invoke(
      deps({ config: config({ webDistDir: emptyDist }) }),
      "GET",
      "/",
    );
    assert.equal(reply.status, 502);
    assert.equal(
      json(reply)["message"],
      "static asset unavailable: index.html",
    );
  } finally {
    rmSync(emptyDist, { recursive: true, force: true });
  }
});

test("static unit: a missing non-index asset inside an existing dist is 404", async () => {
  const reply = await invoke(deps(), "GET", "/missing.js");
  assert.equal(reply.status, 404);
  assert.deepEqual(json(reply), {
    code: "NOT_FOUND",
    message: "unknown path /missing.js",
    exitCode: 2,
  });
});

test("static unit: traversal and decode failures are 404 and stay inside dist", async () => {
  for (const url of [
    "/../.env",
    "/%2e%2e%2fsecret",
    "/%ZZ",
    "/%2fetc/passwd",
  ]) {
    const reply = await invoke(deps(), "GET", url);
    assert.equal(reply.status, 404, url);
    assert.equal(json(reply)["code"], "NOT_FOUND", url);
  }
});
