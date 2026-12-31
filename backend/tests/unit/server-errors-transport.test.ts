// Unit: pure server branches — error mapping (server/errors.ts), loopback
// and transport resolution (server/transport.ts), credential presence
// (hasAwsCredentials in server/app.ts). No I/O, no AWS. resolveTransport is
// driven only via explicit `env`, so the .env/process.env merge path stays in
// the component tier (server-transport-env.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULTS } from "@/core/config";
import {
  badInput,
  CliError,
  complianceFailure,
  missingDependency,
  type ResolvedConfig,
} from "@/core/ports";
import { hasAwsCredentials } from "@/server/app";
import { errorResponse } from "@/server/errors";
import {
  isLoopbackHost,
  NON_LOOPBACK_CONFIRM_KEY,
  resolveTransport,
  TRANSPORT_DEFAULTS,
} from "@/server/transport";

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
    webDistDir: DEFAULTS.webDistDir,
    ...overrides,
  };
}

void config;

// --- errors.ts: exit-code mapping ---

test("exit 2 with key maps to 400 BAD_INPUT naming the key", () => {
  const { status, body } = errorResponse(badInput("PORT", "must be 1-65535"));
  assert.equal(status, 400);
  assert.equal(body.code, "BAD_INPUT");
  assert.equal(body.exitCode, 2);
  assert.equal(body.key, "PORT");
  assert.match(body.message, /PORT/);
});

test("exit 2 without key maps to 400 with no key property", () => {
  const { status, body } = errorResponse(new CliError(2, "bare bad input"));
  assert.equal(status, 400);
  assert.equal(body.code, "BAD_INPUT");
  assert.equal(body.exitCode, 2);
  assert.ok(!("key" in body));
});

test("exit 4 with key maps to 403 GUARDRAIL_BLOCKED naming the key", () => {
  const { status, body } = errorResponse(
    new CliError(4, "guardrail intervened", "gr-1"),
  );
  assert.equal(status, 403);
  assert.equal(body.code, "GUARDRAIL_BLOCKED");
  assert.equal(body.exitCode, 4);
  assert.equal(body.key, "gr-1");
});

test("exit 4 without key maps to 403 with no key property", () => {
  const { status, body } = errorResponse(
    complianceFailure("guardrail 8whkm64jpiec version 1 intervened"),
  );
  assert.equal(status, 403);
  assert.equal(body.code, "GUARDRAIL_BLOCKED");
  assert.equal(body.exitCode, 4);
  assert.ok(!("key" in body));
  assert.match(body.message, /8whkm64jpiec/);
});

test("exit 3 with key maps to 502 DEPENDENCY_ERROR naming the key", () => {
  const { status, body } = errorResponse(
    new CliError(3, "denied for arn:aws:bedrock:x", "arn:aws:bedrock:x"),
  );
  assert.equal(status, 502);
  assert.equal(body.code, "DEPENDENCY_ERROR");
  assert.equal(body.exitCode, 3);
  assert.equal(body.key, "arn:aws:bedrock:x");
});

test("exit 3 without key maps to 502 with no key property", () => {
  const { status, body } = errorResponse(
    missingDependency("run npm install (action: install dependency)"),
  );
  assert.equal(status, 502);
  assert.equal(body.code, "DEPENDENCY_ERROR");
  assert.equal(body.exitCode, 3);
  assert.ok(!("key" in body));
  assert.match(body.message, /npm install/);
});

test("plain Error maps to generic 502 that echoes only the message", () => {
  const { status, body } = errorResponse(new Error("socket hang up"));
  assert.equal(status, 502);
  assert.equal(body.code, "DEPENDENCY_ERROR");
  assert.equal(body.exitCode, 3);
  assert.equal(body.message, "backend dependency failed: socket hang up");
  assert.ok(!("key" in body));
});

test("non-Error throw maps to generic 502 via String()", () => {
  const { status, body } = errorResponse("plain-string-failure");
  assert.equal(status, 502);
  assert.equal(body.code, "DEPENDENCY_ERROR");
  assert.equal(body.exitCode, 3);
  assert.equal(body.message, "backend dependency failed: plain-string-failure");
});

// --- transport.ts: loopback classification ---

test("loopback hosts pass: 127.x, localhost, ::1, mapped ::1", () => {
  assert.equal(isLoopbackHost("127.0.0.1"), true);
  assert.equal(isLoopbackHost("127.0.0.2"), true);
  assert.equal(isLoopbackHost("127.1.2.3"), true);
  assert.equal(isLoopbackHost("localhost"), true);
  assert.equal(isLoopbackHost("LOCALHOST"), true);
  assert.equal(isLoopbackHost("  localhost  "), true);
  assert.equal(isLoopbackHost("::1"), true);
  assert.equal(isLoopbackHost(" ::1 "), true);
  assert.equal(isLoopbackHost("::ffff:127.0.0.1"), true);
  assert.equal(isLoopbackHost("::FFFF:127.0.0.1"), true);
});

test("non-loopback hosts fail: wildcard, LAN, names, empty", () => {
  assert.equal(isLoopbackHost("0.0.0.0"), false);
  assert.equal(isLoopbackHost("192.168.0.1"), false);
  assert.equal(isLoopbackHost("10.0.0.1"), false);
  assert.equal(isLoopbackHost("example.com"), false);
  assert.equal(isLoopbackHost(""), false);
  assert.equal(isLoopbackHost("::ffff:127.0.0.2"), false);
  assert.equal(isLoopbackHost("127.0.0.9999"), false);
});

// --- transport.ts: resolveTransport with explicit env (no file I/O) ---

test("transport defaults are 127.0.0.1:3000", () => {
  assert.deepEqual(
    { ...TRANSPORT_DEFAULTS },
    { host: "127.0.0.1", port: 3000 },
  );
  assert.equal(NON_LOOPBACK_CONFIRM_KEY, "ALLOW_NON_LOOPBACK");
  assert.deepEqual(resolveTransport({ env: {} }), {
    host: "127.0.0.1",
    port: 3000,
  });
});

test("blank HOST and PORT fall back to the defaults", () => {
  assert.deepEqual(resolveTransport({ env: { HOST: "   ", PORT: "" } }), {
    host: "127.0.0.1",
    port: 3000,
  });
});

test("explicit loopback HOST is trimmed and kept", () => {
  assert.deepEqual(resolveTransport({ env: { HOST: "  127.0.0.2  " } }), {
    host: "127.0.0.2",
    port: 3000,
  });
  assert.deepEqual(resolveTransport({ env: { HOST: "LOCALHOST" } }), {
    host: "LOCALHOST",
    port: 3000,
  });
});

test("explicit PORT is trimmed and parsed", () => {
  assert.deepEqual(resolveTransport({ env: { PORT: " 8080 " } }), {
    host: "127.0.0.1",
    port: 8080,
  });
  assert.deepEqual(
    resolveTransport({ env: { HOST: "127.0.0.1", PORT: "1" } }),
    { host: "127.0.0.1", port: 1 },
  );
  assert.deepEqual(resolveTransport({ env: { PORT: "65535" } }), {
    host: "127.0.0.1",
    port: 65535,
  });
});

test("bad PORT values exit 2 naming PORT", () => {
  for (const port of ["abc", "0", "-3", "65536"]) {
    try {
      resolveTransport({ env: { PORT: port } });
    } catch (error) {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 2);
      assert.equal(error.key, "PORT");
      assert.match(error.message, /PORT/);
      continue;
    }
    assert.fail(`expected PORT ${JSON.stringify(port)} to be rejected`);
  }
});

test("non-loopback HOST without confirmation exits 2 naming HOST", () => {
  for (const env of [
    { HOST: "0.0.0.0" },
    { HOST: "192.168.0.1" },
    { HOST: "0.0.0.0", ALLOW_NON_LOOPBACK: "0" },
    { HOST: "0.0.0.0", ALLOW_NON_LOOPBACK: "yes" },
  ]) {
    try {
      resolveTransport({ env });
    } catch (error) {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 2);
      assert.equal(error.key, "HOST");
      assert.match(error.message, /HOST/);
      assert.match(error.message, /ALLOW_NON_LOOPBACK/);
      continue;
    }
    assert.fail(`expected ${JSON.stringify(env)} to be rejected`);
  }
});

test("non-loopback HOST with ALLOW_NON_LOOPBACK=1 is allowed", () => {
  assert.deepEqual(
    resolveTransport({ env: { HOST: "0.0.0.0", ALLOW_NON_LOOPBACK: "1" } }),
    { host: "0.0.0.0", port: 3000 },
  );
});

// --- app.ts: hasAwsCredentials branches ---

// Env-only cases: no shared config or credentials file exists.
const NO_FILES = { exists: () => false, home: () => "/home/none" };

test("credential pair present counts as present", () => {
  assert.equal(
    hasAwsCredentials(
      {
        AWS_ACCESS_KEY_ID: "AKIAx",
        AWS_SECRET_ACCESS_KEY: "s",
      },
      NO_FILES,
    ),
    true,
  );
});

test("half a pair counts as absent", () => {
  assert.equal(
    hasAwsCredentials({ AWS_ACCESS_KEY_ID: "AKIAx" }, NO_FILES),
    false,
  );
  assert.equal(
    hasAwsCredentials({ AWS_SECRET_ACCESS_KEY: "s" }, NO_FILES),
    false,
  );
  assert.equal(
    hasAwsCredentials(
      {
        AWS_ACCESS_KEY_ID: "AKIAx",
        AWS_SECRET_ACCESS_KEY: "",
      },
      NO_FILES,
    ),
    false,
  );
  assert.equal(
    hasAwsCredentials(
      { AWS_ACCESS_KEY_ID: "", AWS_SECRET_ACCESS_KEY: "" },
      NO_FILES,
    ),
    false,
  );
  assert.equal(hasAwsCredentials({}, NO_FILES), false);
});

test("fallback credential sources each count as present", () => {
  assert.equal(hasAwsCredentials({ AWS_PROFILE: "dev" }, NO_FILES), true);
  assert.equal(
    hasAwsCredentials(
      { AWS_CONTAINER_CREDENTIALS_FULL_URI: "http://x" },
      NO_FILES,
    ),
    true,
  );
  assert.equal(
    hasAwsCredentials(
      { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "/v2/x" },
      NO_FILES,
    ),
    true,
  );
});

test("empty fallback values count as absent", () => {
  assert.equal(hasAwsCredentials({ AWS_PROFILE: "" }, NO_FILES), false);
});
