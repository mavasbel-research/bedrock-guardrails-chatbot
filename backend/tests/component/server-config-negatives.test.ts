// Component: UC3 config negative for the web UI server, with fakes at the
// ports. The wiring mirrors src/server/index.ts start(): load config through
// the real env adapter, then build the handler. Zero AWS calls; the fake
// ChatPort records every call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { EnvConfigAdapter } from "@/adapters/env_config";
import { CliError, type ChatPort } from "@/core/ports";
import { createHandler } from "@/server/app";
import { errorResponse } from "@/server/errors";
import { fakeSessions } from "./fakes.ts";

function compose(
  env: NodeJS.ProcessEnv,
  chat: ChatPort,
): ReturnType<typeof createHandler> {
  const config = new EnvConfigAdapter({
    env,
    dotenvPath: join(tmpdir(), "server-config-negatives-missing.env"),
    warn: () => undefined,
  }).load();
  return createHandler({
    config,
    chat,
    guardrails: {
      listTagged: async () => [],
      isVersionReady: async () => true,
    },
    sessions: fakeSessions(),
    credentialsPresent: true,
  });
}

test("UC3 negative component: invalid GUARDRAIL_PII_ACTION is rejected 400 before the fake ChatPort is called", () => {
  const calls = { count: 0 };
  const chat: ChatPort = {
    async converse() {
      calls.count += 1;
      return {
        text: "x",
        stopReason: "end_turn",
        classification: "safe",
        tracePresent: false,
      };
    },
  };
  // Control: a valid action composes a handler.
  assert.equal(
    typeof compose({ GUARDRAIL_PII_ACTION: "mask" }, chat),
    "function",
  );
  let thrown: unknown;
  try {
    compose({ GUARDRAIL_PII_ACTION: "redact" }, chat);
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof CliError);
  assert.equal(thrown.exitCode, 2);
  assert.equal(thrown.key, "GUARDRAIL_PII_ACTION");
  assert.match(thrown.message, /"redact"/);
  const { status, body } = errorResponse(thrown);
  assert.equal(status, 400);
  assert.equal(body.key, "GUARDRAIL_PII_ACTION");
  assert.equal(calls.count, 0);
});
