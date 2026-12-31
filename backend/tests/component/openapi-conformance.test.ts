// Component: executable conformance checks for the backend OpenAPI 0.4.0
// contract in docs/design/backend-openapi.yaml.
// Uses the real HTTP handler with port fakes (and an in-memory SQLite session
// store for session lifecycle cases); no AWS calls and no disk writes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";

import { SqliteSessionAdapter } from "@/adapters/sqlite_sessions";
import { DEFAULTS } from "@/core/config";
import type {
  ChatResult,
  GuardrailPort,
  GuardrailSummary,
  LifecyclePort,
  ResolvedConfig,
  SessionPort,
} from "@/core/ports";
import type { AppDeps } from "@/server/app";
import { invokeApp } from "../app-client.ts";
import { makeConfig } from "./fakes.ts";

const SPEC_PATH = resolve(process.cwd(), "../docs/design/backend-openapi.yaml");
const spec = parse(readFileSync(SPEC_PATH, "utf8")) as Record<string, unknown>;

interface Schema {
  $ref?: string;
  type?: string | string[];
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean;
  items?: Schema;
  minimum?: number;
}

interface SpecComponents {
  schemas: Record<string, Schema>;
}

const components = spec["components"] as SpecComponents;

function resolveRef(input: Schema): Schema {
  if (input.$ref === undefined) return input;
  const path = input.$ref.replace(/^#\//, "").split("/");
  let current: unknown = spec;
  for (const part of path) {
    current = (current as Record<string, unknown>)[part];
  }
  if (current === undefined) {
    throw new Error(`unresolved OpenAPI ref ${input.$ref}`);
  }
  return current as Schema;
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case "null":
      return value === null;
    case "array":
      return Array.isArray(value);
    case "object":
      return (
        typeof value === "object" && value !== null && !Array.isArray(value)
      );
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number";
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    default:
      return true;
  }
}

function validateValue(
  value: unknown,
  input: Schema,
  path: string,
  root: Schema = input,
): void {
  const schema = resolveRef(input);
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => matchesType(value, type))) {
      throw new Error(
        `${path}: expected type ${types.join("|")}, got ${typeof value}`,
      );
    }
  }
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    throw new Error(`${path}: value ${JSON.stringify(value)} is not in enum`);
  }
  if (typeof schema.minimum === "number" && typeof value === "number") {
    if (value < schema.minimum) {
      throw new Error(
        `${path}: value ${value} is below minimum ${schema.minimum}`,
      );
    }
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    value.forEach((item, index) => {
      validateValue(item, schema.items as Schema, `${path}[${index}]`, root);
    });
  }
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    for (const required of schema.required ?? []) {
      if (!(required in obj)) {
        throw new Error(`${path}: missing required property ${required}`);
      }
    }
    const properties = schema.properties ?? {};
    for (const [key, property] of Object.entries(properties)) {
      if (key in obj) {
        validateValue(obj[key], property, `${path}.${key}`, root);
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(obj)) {
        if (!(key in properties)) {
          throw new Error(`${path}: unexpected property ${key}`);
        }
      }
    }
  }
}

function assertSchema(name: string, value: unknown): void {
  validateValue(value, components.schemas[name] as Schema, name);
}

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

function safeResult(text = "hello back"): ChatResult {
  return {
    text,
    stopReason: "end_turn",
    classification: "safe",
    tracePresent: false,
  };
}

function emptySessions(): SessionPort {
  return {
    async create() {
      throw new Error("unexpected SessionPort.create call");
    },
    async list() {
      return [];
    },
    async get() {
      return null;
    },
    async appendTurn() {
      return null;
    },
    async rename() {
      return null;
    },
    async delete() {
      return false;
    },
  };
}

function baseDeps(
  options: {
    config?: ResolvedConfig;
    converse?: () => Promise<ChatResult>;
    listTagged?: GuardrailPort["listTagged"];
    versionReady?: GuardrailPort["isVersionReady"];
    lifecycle?: LifecyclePort;
    credentialsPresent?: boolean;
    sessions?: SessionPort;
  } = {},
): AppDeps {
  const sessions = options.sessions ?? emptySessions();
  return {
    config:
      options.config ?? makeConfig({ guardrailId: "g-1", webDistDir: "." }),
    chat: {
      async converse() {
        return (options.converse ?? (async () => safeResult()))();
      },
    },
    guardrails: {
      listTagged:
        options.listTagged ??
        (async (): Promise<GuardrailSummary[]> => [
          {
            id: "g-1",
            arn: "arn:aws:bedrock:us-east-1:111122223333:guardrail/g-1",
          },
        ]),
      isVersionReady: options.versionReady ?? (async () => true),
    },
    sessions,
    credentialsPresent: options.credentialsPresent ?? true,
    ...(options.lifecycle === undefined
      ? {}
      : { lifecycle: options.lifecycle }),
  };
}

test("OAS-00: spec parses and declares OpenAPI 3.1.1 version 0.4.0", () => {
  assert.equal(spec["openapi"], "3.1.1");
  const info = spec["info"] as { version: string };
  assert.equal(info.version, "0.4.0");
  assert.ok(components.schemas["Error"]);
});

test("OAS-01: chat safe returns 200 ChatResult", async () => {
  const recorded = await invoke(
    baseDeps(),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "hello" }),
  );
  assert.equal(recorded.status, 200);
  assertSchema("ChatResult", json(recorded));
});

test("OAS-02: chat blocked returns 403 GUARDRAIL_BLOCKED exit 4", async () => {
  const recorded = await invoke(
    baseDeps({
      converse: async () => ({
        text: "",
        stopReason: "guardrail_intervened",
        classification: "blocked",
        tracePresent: false,
      }),
    }),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "blocked" }),
  );
  assert.equal(recorded.status, 403);
  const body = json(recorded);
  assertSchema("Error", body);
  assert.equal(body["code"], "GUARDRAIL_BLOCKED");
  assert.equal(body["exitCode"], 4);
});

test("OAS-03: chat invalid input returns 400 BAD_INPUT exit 2 with key", async () => {
  for (const body of [
    JSON.stringify({ prompt: "" }),
    JSON.stringify({ prompt: "hello", caps: { turns: 99 } }),
    "{not-json",
  ]) {
    const recorded = await invoke(baseDeps(), "POST", "/api/chat", body);
    assert.equal(recorded.status, 400);
    const parsed = json(recorded);
    assertSchema("Error", parsed);
    assert.equal(parsed["code"], "BAD_INPUT");
    assert.equal(parsed["exitCode"], 2);
    assert.equal(typeof parsed["key"], "string");
  }
});

test("OAS-04: status healthy returns all six required fields", async () => {
  const recorded = await invoke(baseDeps(), "GET", "/api/status");
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assertSchema("StatusResult", body);
  assert.equal(body["guardrailLive"], true);
  assert.equal(body["model"], DEFAULTS.bedrockModelId);
  assert.equal(body["region"], DEFAULTS.awsRegion);
});

test("OAS-05: status guardrail lookup failure returns 200 guardrailLive false", async () => {
  const recorded = await invoke(
    baseDeps({
      listTagged: async () => {
        throw new Error("lookup failed");
      },
    }),
    "GET",
    "/api/status",
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assertSchema("StatusResult", body);
  assert.equal(body["guardrailLive"], false);
});

test("OAS-06: teardown with lifecycle returns production deletion report", async () => {
  const lifecycle: LifecyclePort = {
    async ensure() {
      throw new Error("ensure must not be called");
    },
    async destroy() {
      return {
        taggedGuardrails: [
          {
            id: "g-1",
            arn: "arn:aws:bedrock:us-east-1:111122223333:guardrail/g-1",
          },
        ],
        deletedGuardrails: 1,
        deletedBudget: true,
      };
    },
  };
  const recorded = await invoke(
    baseDeps({ lifecycle }),
    "POST",
    "/api/teardown-prove",
    "{}",
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assertSchema("TeardownReport", body);
  assert.equal(body["checkMode"], false);
  assert.equal(body["deleted"], true);
  assert.equal(body["deletedGuardrails"], 1);
  assert.equal(body["deletedBudget"], true);
});

test("OAS-07: teardown without lifecycle returns check-mode report", async () => {
  const recorded = await invoke(
    baseDeps(),
    "POST",
    "/api/teardown-prove",
    "{}",
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assertSchema("TeardownReport", body);
  assert.equal(body["checkMode"], true);
  assert.equal(body["deleted"], false);
});

test("OAS-08: session create returns 201 SessionResult for safe, masked and blocked", async () => {
  const outcomes: ChatResult[] = [
    safeResult("safe reply"),
    {
      text: "masked {EMAIL}",
      stopReason: "guardrail_intervened",
      classification: "masked",
      tracePresent: true,
    },
    {
      text: "",
      stopReason: "guardrail_intervened",
      classification: "blocked",
      tracePresent: true,
    },
  ];
  let index = 0;
  let id = 0;
  const sessions = new SqliteSessionAdapter(":memory:", {
    now: () => "2026-12-29T00:00:00.000Z",
    newId: () => `00000000-0000-4000-8000-00000000000${++id}`,
  });
  const deps = baseDeps({
    sessions,
    converse: async () => outcomes[index++] as ChatResult,
  });
  try {
    for (const expected of ["safe", "masked", "blocked"]) {
      const recorded = await invoke(
        deps,
        "POST",
        "/api/sessions",
        JSON.stringify({ prompt: "first prompt" }),
      );
      assert.equal(recorded.status, 201);
      const body = json(recorded);
      assertSchema("SessionResult", body);
      const session = body["session"] as Record<string, unknown>;
      const turns = session["turns"] as Array<Record<string, unknown>>;
      assert.equal(turns[0]?.["classification"], expected);
      if (expected === "blocked") {
        assert.equal(turns[0]?.["reply"], null);
      }
    }
  } finally {
    sessions.close();
  }
});

test("OAS-09: session cap and prompt negatives are 400 and write no rows", async () => {
  const sessions = new SqliteSessionAdapter(":memory:", {
    now: () => "2026-12-29T00:00:00.000Z",
    newId: () => "11111111-1111-4111-8111-111111111111",
  });
  const deps = baseDeps({
    config: makeConfig({ guardrailId: "g-1", maxTurns: 2, maxTokens: 512 }),
    sessions,
  });
  try {
    const created = await invoke(
      deps,
      "POST",
      "/api/sessions",
      JSON.stringify({ prompt: "first" }),
    );
    assert.equal(created.status, 201);
    const id = (json(created)["session"] as Record<string, unknown>)["id"];
    const url = `/api/sessions/${String(id)}/messages`;
    const overTokens = await invoke(
      deps,
      "POST",
      url,
      JSON.stringify({ prompt: "x".repeat(2052) }),
    );
    assert.equal(overTokens.status, 400);
    const overTokensBody = json(overTokens);
    assertSchema("Error", overTokensBody);
    assert.equal(overTokensBody["key"], "MAX_TOKENS");
    const second = await invoke(
      deps,
      "POST",
      url,
      JSON.stringify({ prompt: "second" }),
    );
    assert.equal(second.status, 201);
    const overTurns = await invoke(
      deps,
      "POST",
      url,
      JSON.stringify({ prompt: "third" }),
    );
    assert.equal(overTurns.status, 400);
    const overTurnsBody = json(overTurns);
    assertSchema("Error", overTurnsBody);
    assert.equal(overTurnsBody["key"], "MAX_TURNS");
    const extra = await invoke(
      deps,
      "POST",
      url,
      JSON.stringify({ prompt: "fourth", extra: true }),
    );
    assert.equal(extra.status, 400);
    const extraBody = json(extra);
    assertSchema("Error", extraBody);
    assert.equal(extraBody["key"], "prompt");
    const listed = await invoke(deps, "GET", "/api/sessions");
    assert.equal(listed.status, 200);
    const body = json(listed);
    assertSchema("SessionsResult", body);
    const summaries = body["sessions"] as Array<Record<string, unknown>>;
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0]?.["turnCount"], 2);
  } finally {
    sessions.close();
  }
});

test("OAS-10: unknown or malformed session id returns 404 NOT_FOUND", async () => {
  const missingId = "11111111-1111-4111-8111-111111111111";
  for (const [method, url] of [
    ["GET", `/api/sessions/${missingId}`],
    ["POST", `/api/sessions/${missingId}/messages`],
    ["DELETE", `/api/sessions/${missingId}`],
    ["GET", "/api/sessions/not-a-uuid"],
  ] as const) {
    const body =
      method === "POST" ? JSON.stringify({ prompt: "hello" }) : undefined;
    const recorded = await invoke(baseDeps(), method, url, body);
    assert.equal(recorded.status, 404);
    const parsed = json(recorded);
    assertSchema("Error", parsed);
    assert.equal(parsed["code"], "NOT_FOUND");
    assert.equal(parsed["exitCode"], 2);
    assert.match(String(parsed["message"]), /^session not found: /);
  }
});

test("OAS-11: delete existing session returns 204 and removes it from list", async () => {
  const sessions = new SqliteSessionAdapter(":memory:", {
    now: () => "2026-12-29T00:00:00.000Z",
    newId: () => "22222222-2222-4222-8222-222222222222",
  });
  const deps = baseDeps({ sessions });
  try {
    const created = await invoke(
      deps,
      "POST",
      "/api/sessions",
      JSON.stringify({ prompt: "delete me" }),
    );
    assert.equal(created.status, 201);
    const id = (json(created)["session"] as Record<string, unknown>)["id"];
    const deleted = await invoke(deps, "DELETE", `/api/sessions/${String(id)}`);
    assert.equal(deleted.status, 204);
    assert.equal(deleted.text, "");
    const listed = await invoke(deps, "GET", "/api/sessions");
    assert.equal(listed.status, 200);
    const body = json(listed);
    assertSchema("SessionsResult", body);
    assert.deepEqual(body["sessions"], []);
  } finally {
    sessions.close();
  }
});

test("OAS-12: wrong method on API paths returns 405 BAD_INPUT exit 2", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  for (const [method, url] of [
    ["GET", "/api/chat"],
    ["POST", "/api/status"],
    ["GET", "/api/teardown-prove"],
    ["DELETE", "/api/sessions"],
    ["PUT", `/api/sessions/${id}`],
    ["GET", `/api/sessions/${id}/messages`],
  ] as const) {
    const recorded = await invoke(baseDeps(), method, url);
    assert.equal(recorded.status, 405);
    const body = json(recorded);
    assertSchema("Error", body);
    assert.equal(body["code"], "BAD_INPUT");
    assert.equal(body["exitCode"], 2);
  }
});

test("OAS-14: spec lists every implemented JSON operation and request schema", () => {
  const paths = spec["paths"] as Record<string, Record<string, unknown>>;
  const operations = Object.entries(paths).flatMap(([path, methods]) =>
    Object.keys(methods)
      .filter((method) => method !== "parameters")
      .map((method) => `${method.toUpperCase()} ${path}`),
  );
  assert.deepEqual(operations.sort(), [
    "DELETE /api/sessions/{id}",
    "GET /api/resources",
    "GET /api/sessions",
    "GET /api/sessions/{id}",
    "GET /api/status",
    "PATCH /api/sessions/{id}",
    "POST /api/chat",
    "POST /api/sessions",
    "POST /api/sessions/{id}/messages",
    "POST /api/teardown-prove",
  ]);
  assert.ok(components.schemas["RenameSessionRequest"]);
});

test("OAS-15: resources check returns TeardownReport and never deletes", async () => {
  let destroyed = 0;
  const lifecycle: LifecyclePort = {
    async ensure() {
      throw new Error("ensure must not be called");
    },
    async destroy() {
      destroyed += 1;
      throw new Error("destroy must not be called");
    },
  };
  const recorded = await invoke(
    baseDeps({
      lifecycle,
      listTagged: async () => [
        {
          id: "g-1",
          arn: "arn:aws:bedrock:us-east-1:111122223333:guardrail/g-1",
        },
      ],
    }),
    "GET",
    "/api/resources",
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assertSchema("TeardownReport", body);
  assert.equal(body["checkMode"], true);
  assert.equal(body["deleted"], false);
  assert.equal(destroyed, 0);
  const listed = body["taggedGuardrails"] as Array<Record<string, unknown>>;
  assert.deepEqual(listed, [
    {
      id: "g-1",
      arn: "arn:aws:bedrock:us-east-1:111122223333:guardrail/g-1",
    },
  ]);
});

test("OAS-16: PATCH rename returns SessionResult and rejects bad bodies", async () => {
  const sessions = new SqliteSessionAdapter(":memory:", {
    now: () => "2026-12-29T00:00:00.000Z",
    newId: () => "33333333-3333-4333-8333-333333333333",
  });
  const deps = baseDeps({ sessions });
  try {
    const created = await invoke(
      deps,
      "POST",
      "/api/sessions",
      JSON.stringify({ prompt: "first prompt" }),
    );
    assert.equal(created.status, 201);
    const id = (json(created)["session"] as Record<string, unknown>)["id"];
    const renamed = await invoke(
      deps,
      "PATCH",
      `/api/sessions/${String(id)}`,
      JSON.stringify({ title: "  new   title  " }),
    );
    assert.equal(renamed.status, 200);
    const body = json(renamed);
    assertSchema("SessionResult", body);
    assert.equal(
      (body["session"] as Record<string, unknown>)["title"],
      "new title",
    );
    for (const raw of [
      JSON.stringify({ title: "   " }),
      JSON.stringify({ title: "ok", extra: true }),
      "{not-json",
    ]) {
      const rejected = await invoke(
        deps,
        "PATCH",
        `/api/sessions/${String(id)}`,
        raw,
      );
      assert.equal(rejected.status, 400);
      const error = json(rejected);
      assertSchema("Error", error);
      assert.equal(error["key"], "title");
    }
    const missing = await invoke(
      deps,
      "PATCH",
      "/api/sessions/11111111-1111-4111-8111-111111111111",
      JSON.stringify({ title: "valid" }),
    );
    assert.equal(missing.status, 404);
    assertSchema("Error", json(missing));
  } finally {
    sessions.close();
  }
});

test("OAS-17: status reports guardrailLive false when id is listed but version is not ready", async () => {
  const recorded = await invoke(
    baseDeps({ versionReady: async () => false }),
    "GET",
    "/api/status",
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assertSchema("StatusResult", body);
  assert.equal(body["guardrailLive"], false);
});

test("OAS-13: error response never leaks prompt text or credential-looking values", async () => {
  const prompt = "SECRET_PROMPT_VALUE_123";
  const cases: Array<{
    status: number;
    code: string;
    exitCode: number;
    run: () => Promise<Recorded>;
  }> = [
    {
      status: 400,
      code: "BAD_INPUT",
      exitCode: 2,
      run: () =>
        invoke(baseDeps(), "POST", "/api/chat", JSON.stringify({ prompt: "" })),
    },
    {
      status: 403,
      code: "GUARDRAIL_BLOCKED",
      exitCode: 4,
      run: () =>
        invoke(
          baseDeps({
            converse: async () => ({
              text: "",
              stopReason: "guardrail_intervened",
              classification: "blocked",
              tracePresent: false,
            }),
          }),
          "POST",
          "/api/chat",
          JSON.stringify({ prompt }),
        ),
    },
    {
      status: 404,
      code: "NOT_FOUND",
      exitCode: 2,
      run: () => invoke(baseDeps(), "GET", "/api/sessions/not-a-uuid"),
    },
    {
      status: 405,
      code: "BAD_INPUT",
      exitCode: 2,
      run: () => invoke(baseDeps(), "GET", "/api/chat"),
    },
    {
      status: 502,
      code: "DEPENDENCY_ERROR",
      exitCode: 3,
      run: () =>
        invoke(
          baseDeps({
            converse: async () => {
              throw new Error(
                "access denied for arn:aws:bedrock:us-east-1:111122223333:guardrail/g-1",
              );
            },
          }),
          "POST",
          "/api/sessions",
          JSON.stringify({ prompt }),
        ),
    },
  ];
  for (const entry of cases) {
    const recorded = await entry.run();
    assert.equal(recorded.status, entry.status);
    const body = json(recorded);
    assertSchema("Error", body);
    assert.equal(body["code"], entry.code);
    assert.equal(body["exitCode"], entry.exitCode);
    assert.ok(!recorded.text.includes(prompt));
    assert.ok(!/secret|token|password/i.test(String(body["message"])));
  }
});
