// Web UI offline conformance: the three HTTP routes against the approved
// OpenAPI contract (docs/design/backend-openapi.yaml) plus the
// static asset wiring, using port fakes only — zero AWS calls. Offline rows
// only. Rows the frozen backend cannot satisfy are explicit GAP tests that
// document observed behavior; owning layer is the step-2 backend, which this
// step must not change.
import { after, test } from "node:test";
import assert from "node:assert/strict";

import {
  missingDependency,
  type ChatResult,
  type ResolvedConfig,
} from "@/core/ports";
import type { AppDeps } from "@/server/app";
import { invokeApp } from "../app-client.ts";
import {
  fakeGuardrail,
  fakeSessions,
  makeConfig,
  makeDistFixture,
} from "./fakes.ts";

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

function safeResult(text: string): ChatResult {
  return {
    text,
    stopReason: "end_turn",
    classification: "safe",
    tracePresent: false,
  };
}

function depsWith(
  converse: (
    request: { prompt: string; turns: number },
    config: ResolvedConfig,
  ) => Promise<ChatResult>,
  calls: { count: number },
  summaries: { id: string; arn: string }[] = [],
  guardrailCalls: { count: number } = { count: 0 },
): AppDeps {
  return {
    config: makeConfig({ webDistDir: DIST.dir }),
    chat: {
      async converse(request, config): Promise<ChatResult> {
        calls.count += 1;
        return converse(request, config);
      },
    },
    guardrails: {
      async listTagged(tagKey: string, tagValue: string) {
        guardrailCalls.count += 1;
        return fakeGuardrail(summaries, { tag: "" }).listTagged(
          tagKey,
          tagValue,
        );
      },
      async isVersionReady() {
        return true;
      },
    },
    sessions: fakeSessions(),
    credentialsPresent: true,
  };
}

test("valid turn within caps: 200 with exact ChatResult keys", async () => {
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => safeResult("hello back"), calls),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "hello", caps: { turns: 1 } }),
  );
  assert.equal(recorded.status, 200);
  const body = json(recorded);
  assert.deepEqual(Object.keys(body).sort(), [
    "classification",
    "stopReason",
    "text",
  ]);
  assert.equal(body["classification"], "safe");
  assert.equal(calls.count, 1);
});

test("blocked turn: 403 exit 4 naming guardrail id and version", async () => {
  const calls = { count: 0 };
  const config = makeConfig();
  const recorded = await invoke(
    depsWith(
      async () => ({
        text: "",
        stopReason: "guardrail_intervened",
        classification: "blocked",
        tracePresent: true,
      }),
      calls,
    ),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "denied topic", caps: { turns: 1 } }),
  );
  assert.equal(recorded.status, 403);
  const body = json(recorded);
  assert.equal(body["code"], "GUARDRAIL_BLOCKED");
  assert.equal(body["exitCode"], 4);
  assert.match(
    String(body["message"]),
    new RegExp(`${config.guardrailId}.*${config.guardrailVersion}`),
  );
  assert.equal(calls.count, 1);
});

test("prompt over MAX_TOKENS: 400 exit 2 naming MAX_TOKENS, zero calls", async () => {
  const calls = { count: 0 };
  const config = makeConfig();
  const over = "x".repeat(4 * config.maxTokens + 1);
  const recorded = await invoke(
    depsWith(async () => safeResult("unreached"), calls),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: over }),
  );
  assert.equal(recorded.status, 400);
  const body = json(recorded);
  assert.equal(body["exitCode"], 2);
  assert.equal(body["key"], "MAX_TOKENS");
  assert.equal(calls.count, 0);
});

test("turns over MAX_TURNS: 400 exit 2 naming MAX_TURNS, zero calls", async () => {
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => safeResult("unreached"), calls),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "hi", caps: { turns: 99 } }),
  );
  assert.equal(recorded.status, 400);
  const body = json(recorded);
  assert.equal(body["exitCode"], 2);
  assert.equal(body["key"], "MAX_TURNS");
  assert.equal(calls.count, 0);
});

test("empty prompt: 400 naming prompt, zero calls", async () => {
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => safeResult("unreached"), calls),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "" }),
  );
  assert.equal(recorded.status, 400);
  const body = json(recorded);
  assert.equal(body["exitCode"], 2);
  assert.match(String(body["message"]), /prompt/);
  assert.equal(calls.count, 0);
});

test("AWS denial via fake: 502 exit 3 naming ARN/action, no secrets", async () => {
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => {
      throw missingDependency(
        "User is not authorized to perform bedrock:Converse on arn:aws:bedrock:us-east-1:123:guardrail/abc",
      );
    }, calls),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "hi" }),
  );
  assert.equal(recorded.status, 502);
  const body = json(recorded);
  assert.equal(body["exitCode"], 3);
  assert.match(String(body["message"]), /arn:aws:bedrock/);
  assert.doesNotMatch(recorded.text, /AKIA|SECRET/i);
  assert.equal(calls.count, 1);
});

test("missing dependency via fake: 502 exit 3 with install action", async () => {
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => {
      throw missingDependency("AWS SDK absent: run npm install");
    }, calls),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "hi" }),
  );
  assert.equal(recorded.status, 502);
  assert.equal(json(recorded)["exitCode"], 3);
  assert.match(recorded.text, /npm install/);
});

test("malformed JSON body: 400 documented error, zero calls", async () => {
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => safeResult("unreached"), calls),
    "POST",
    "/api/chat",
    "{not json",
  );
  assert.equal(recorded.status, 400);
  assert.equal(json(recorded)["exitCode"], 2);
  assert.equal(calls.count, 0);
});

test("GET /api/status healthy: 200 booleans/IDs only, no secrets", async () => {
  const calls = { count: 0 };
  const guardrailCalls = { count: 0 };
  const recorded = await invoke(
    depsWith(
      async () => safeResult("unreached"),
      calls,
      // guardrailLive is true only when the probe lists the configured id.
      [
        {
          id: makeConfig().guardrailId,
          arn: "arn:aws:bedrock:us-east-1:000000000000:guardrail/configured",
        },
      ],
      guardrailCalls,
    ),
    "GET",
    "/api/status",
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
  assert.equal(typeof body["credentialsPresent"], "boolean");
  assert.equal(typeof body["guardrailLive"], "boolean");
  assert.equal(body["guardrailLive"], true);
  assert.doesNotMatch(recorded.text, /secret|AKIA/i);
  assert.equal(calls.count, 0);
});

test("GET /api/status degraded fake: 200 with guardrailLive false", async () => {
  const calls = { count: 0 };
  const deps = depsWith(async () => safeResult("unreached"), calls);
  deps.guardrails = {
    async listTagged(): Promise<never[]> {
      throw missingDependency("probe failed");
    },
    async isVersionReady() {
      return true;
    },
  };
  const recorded = await invoke(deps, "GET", "/api/status");
  assert.equal(recorded.status, 200);
  assert.equal(json(recorded)["guardrailLive"], false);
  assert.equal(calls.count, 0);
});

test("POST /api/teardown-prove: 200 checkMode, deleted false, inventory kept", async () => {
  const calls = { count: 0 };
  const summaries = [{ id: "gr-1", arn: "arn:aws:bedrock:r:1:guardrail/gr-1" }];
  const first = await invoke(
    depsWith(async () => safeResult("unreached"), calls, summaries),
    "POST",
    "/api/teardown-prove",
    "{}",
  );
  assert.equal(first.status, 200);
  const body = json(first);
  assert.equal(body["checkMode"], true);
  assert.equal(body["deleted"], false);
  assert.deepEqual(body["taggedGuardrails"], summaries);
  const second = await invoke(
    depsWith(async () => safeResult("unreached"), calls, summaries),
    "POST",
    "/api/teardown-prove",
    "{}",
  );
  assert.deepEqual(json(second)["taggedGuardrails"], summaries);
  assert.equal(calls.count, 0);
});

test("method rejection: GET /api/chat and DELETE /api/teardown-prove are 405 with zero side effects", async () => {
  const calls = { count: 0 };
  const guardrailCalls = { count: 0 };
  const deps = depsWith(
    async () => safeResult("unreached"),
    calls,
    [],
    guardrailCalls,
  );
  const getChat = await invoke(deps, "GET", "/api/chat");
  assert.equal(getChat.status, 405);
  assert.equal(json(getChat)["exitCode"], 2);
  const deleteProve = await invoke(deps, "DELETE", "/api/teardown-prove");
  assert.equal(deleteProve.status, 405);
  assert.equal(json(deleteProve)["exitCode"], 2);
  assert.equal(calls.count, 0);
  assert.equal(guardrailCalls.count, 0);
});

test("static assets: / serves the screen, css/js with correct types", async () => {
  const calls = { count: 0 };
  const deps = depsWith(async () => safeResult("unreached"), calls);
  const root = await invoke(deps, "GET", "/");
  assert.equal(root.status, 200);
  assert.match(String(root.headers["content-type"]), /text\/html/);
  assert.match(root.text, /Experiment Chat/);
  const css = await invoke(deps, "GET", "/styles.css");
  assert.equal(css.status, 200);
  assert.match(String(css.headers["content-type"]), /text\/css/);
  const js = await invoke(deps, "GET", "/app.js");
  assert.equal(js.status, 200);
  assert.match(String(js.headers["content-type"]), /text\/javascript/);
  assert.match(js.text, /\/api\/chat/);
  assert.equal(calls.count, 0);
});

test("unknown path keeps the existing 404 JSON behavior", async () => {
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => safeResult("unreached"), calls),
    "GET",
    "/nope",
  );
  assert.equal(recorded.status, 404);
  assert.equal(json(recorded)["exitCode"], 2);
  assert.equal(calls.count, 0);
});

test("GAP (owning layer: frozen backend): non-JSON media type has no 415; body still parsed", async () => {
  // OpenAPI documents no 415 and the backend never emits one: a valid JSON
  // body is accepted regardless of media handling. Recorded, not conformant.
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => safeResult("reached"), calls),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "hi" }),
  );
  assert.equal(recorded.status, 200);
  assert.equal(calls.count, 1);
});

test("GAP (owning layer: frozen backend): extra unknown fields are ignored, not 400", async () => {
  // Contract schemas set additionalProperties: false, but the backend reads
  // only known keys and ignores the rest. Recorded, not conformant.
  const calls = { count: 0 };
  const recorded = await invoke(
    depsWith(async () => safeResult("reached"), calls),
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "hi", unknownField: true }),
  );
  assert.equal(recorded.status, 200);
  assert.equal(calls.count, 1);
});
