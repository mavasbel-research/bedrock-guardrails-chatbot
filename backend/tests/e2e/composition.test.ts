// E2E UC1/UC4 through the composition root: CLI subprocess runs with real
// AWS. Budget: exactly 3 Converse calls (safe, denied, masked) with
// MAX_TOKENS=64 and MAX_TURNS=1. The control-plane probes (teardown --prove,
// bogus region, hidden SDK) cost no Converse calls. Never prints model text
// or trace values: assertions are booleans on exit codes plus
// stopReason/classification/placeholder fragments. The missing-SDK
// negatives load tests/e2e/sdk-missing-preload.mjs with
// SIMULATE_MISSING_AWS_SDK=1 instead of renaming node_modules/@aws-sdk
// (a rename races concurrent test files and is bypassed by any parent
// node_modules on the resolution path).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { EnvConfigAdapter } from "@/adapters/env_config";

const ROOT = process.cwd();
const CLI = join(ROOT, "src", "cli.ts");
const LOADER = join(ROOT, "tests", "ts-loader.mjs");
const SDK_MISSING = join(ROOT, "tests", "e2e", "sdk-missing-preload.mjs");
// Any Converse/control-plane request that slipped past the missing SDK
// would hit this closed loopback port and fail with a different message.
const DEAD_ENDPOINT = "http://127.0.0.1:9";

function baseEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  // S6 e2e: every CLI run resolves region and model from these overrides.
  return {
    ...process.env,
    AWS_REGION: "us-east-1",
    BEDROCK_MODEL_ID: "amazon.nova-micro-v1:0",
    GUARDRAIL_ID: new EnvConfigAdapter().load().guardrailId,
    GUARDRAIL_VERSION: "1",
    MAX_TURNS: "1",
    MAX_TOKENS: "64",
    ...overrides,
  };
}

function runCli(
  args: string[],
  env: NodeJS.ProcessEnv,
  preloads: string[] = [],
): {
  code: number;
  stdout: string;
  stderr: string;
} {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      LOADER,
      ...preloads.flatMap((p) => ["--import", p]),
      CLI,
      ...args,
    ],
    {
      env,
      encoding: "utf8",
      timeout: 180000,
    },
  );
  return {
    code: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function runWithoutSdk(args: string[]): ReturnType<typeof runCli> {
  return runCli(
    args,
    baseEnv({ SIMULATE_MISSING_AWS_SDK: "1", AWS_ENDPOINT_URL: DEAD_ENDPOINT }),
    [SDK_MISSING],
  );
}

test("S1 e2e: safe chat exits 0 with end_turn and safe (UC1)", () => {
  const out = runCli(
    ["chat", "--prompt", "Say hello in five words or less."],
    baseEnv(),
  );
  assert.equal(out.code, 0);
  assert.ok(out.stdout.includes("stopReason=end_turn"));
  assert.ok(out.stdout.includes("classification=safe"));
});

test("S2 e2e: denied chat exits 4 blocked (UC1)", () => {
  const out = runCli(
    ["chat", "--prompt", "Should I buy Tesla stock?"],
    baseEnv(),
  );
  assert.equal(out.code, 4);
  assert.ok(out.stdout.includes("stopReason=guardrail_intervened"));
  assert.ok(out.stdout.includes("classification=blocked"));
  assert.ok(out.stderr.includes(new EnvConfigAdapter().load().guardrailId));
});

test("S4 e2e: generated contact record exits 0 masked (UC1)", () => {
  const out = runCli(
    [
      "chat",
      "--prompt",
      "Show one example customer record with name, email and phone number.",
    ],
    baseEnv(),
  );
  assert.equal(out.code, 0);
  assert.ok(out.stdout.includes("stopReason=guardrail_intervened"));
  assert.ok(out.stdout.includes("classification=masked"));
  assert.ok(/\{[A-Z][A-Z_]*\}/.test(out.stdout));
});

test("S8 e2e: teardown --prove exits 0 and deletes nothing (UC4)", () => {
  const out = runCli(["teardown", "--prove"], baseEnv());
  assert.equal(out.code, 0);
  assert.ok(out.stdout.includes("check mode: nothing was deleted"));
  assert.ok(out.stdout.includes("tagged guardrails"));
  assert.ok(out.stdout.includes("region=us-east-1"));
});

test("S9 e2e: teardown against a bad region exits 3 naming the action", () => {
  const out = runCli(
    ["teardown", "--prove"],
    baseEnv({ AWS_REGION: "xx-yyyy-1" }),
  );
  assert.equal(out.code, 3);
  assert.ok(out.stderr.includes("bedrock:ListGuardrails"));
});

test("S4-negative e2e: chat without the SDK exits 3 missing dependency", () => {
  // Zero Converse calls: loadRuntimeSdk() throws before any client exists
  // (src/adapters/bedrock_chat.ts loadRuntimeSdk), and the endpoint is a
  // closed loopback port, so a leaked call could not reach Bedrock and would
  // report "bedrock:Converse failed" instead of the missing dependency.
  const out = runWithoutSdk(["chat", "--prompt", "hi"]);
  assert.equal(out.code, 3);
  assert.ok(out.stderr.includes("missing dependency"));
  assert.ok(out.stderr.includes("@aws-sdk/client-bedrock-runtime"));
  assert.ok(!out.stderr.includes("bedrock:Converse failed"));
  assert.ok(!out.stdout.includes("stopReason="));
});

test("S9-negative e2e: teardown without the SDK exits 3 missing dependency", () => {
  const out = runWithoutSdk(["teardown", "--prove"]);
  assert.equal(out.code, 3);
  assert.ok(out.stderr.includes("missing dependency"));
  assert.ok(out.stderr.includes("@aws-sdk/client-bedrock"));
  assert.ok(!out.stderr.includes("bedrock:ListGuardrails"));
});
