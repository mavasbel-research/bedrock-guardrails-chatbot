// E2E offline S5/S6/S7 (UC2) plus CLI contract: composition-root subprocess
// runs that never reach AWS. No Converse calls, no SDK loads. Asserts exit
// codes plus the exact key or fragment on stderr/stdout; model text is never
// printed, only boolean checks and exit codes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const CLI = join(ROOT, "src", "cli.ts");
const LOADER = join(ROOT, "tests", "ts-loader.mjs");

function baseEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    AWS_REGION: "us-east-1",
    BEDROCK_MODEL_ID: "amazon.nova-micro-v1:0",
    GUARDRAIL_ID: "95xday5c95ho",
    GUARDRAIL_VERSION: "1",
    MAX_TURNS: "1",
    MAX_TOKENS: "64",
    ...overrides,
  };
}

function runCli(
  args: string[],
  env: NodeJS.ProcessEnv,
): {
  code: number;
  stdout: string;
  stderr: string;
} {
  const result = spawnSync(
    process.execPath,
    ["--import", LOADER, CLI, ...args],
    {
      env,
      encoding: "utf8",
      timeout: 120000,
    },
  );
  return {
    code: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

test("S6 e2e: top-level --help exits 0 with usage (UC2)", () => {
  const out = runCli(["--help"], baseEnv());
  assert.equal(out.code, 0);
  assert.ok(out.stdout.includes("Usage:"));
});

test("S6 e2e: bare invocation exits 0 with usage (UC2)", () => {
  const out = runCli([], baseEnv());
  assert.equal(out.code, 0);
  assert.ok(out.stdout.includes("Usage:"));
});

test("S6 e2e: chat --help exits 0 naming the pinned version (UC2)", () => {
  const out = runCli(["chat", "--help"], baseEnv());
  assert.equal(out.code, 0);
  assert.ok(out.stdout.includes("pinned"));
});

test("S6 e2e: teardown --prove --help exits 0 in check mode (UC4)", () => {
  const out = runCli(["teardown", "--prove", "--help"], baseEnv());
  assert.equal(out.code, 0);
  assert.ok(out.stdout.includes("Check mode"));
});

test("S7 e2e: teardown without --prove exits 2", () => {
  const out = runCli(["frobnicate"], baseEnv());
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("unknown command"));
});

test("S7 e2e: guardrail lifecycle stub exits 2", () => {
  const out = runCli(["guardrail", "create"], baseEnv());
  assert.equal(out.code, 2);
});

test("S7 e2e: chat without --prompt exits 2", () => {
  const out = runCli(["chat"], baseEnv());
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("chat requires --prompt"));
});

test("S7 e2e: chat with an empty --prompt exits 2", () => {
  const out = runCli(["chat", "--prompt", ""], baseEnv());
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("chat requires --prompt"));
});

test("S7 e2e: non-integer --turns exits 2 naming --turns", () => {
  const out = runCli(["chat", "--prompt", "hi", "--turns", "abc"], baseEnv());
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("--turns: must be a positive integer"));
});

test("S7 e2e: zero --turns exits 2 naming --turns", () => {
  const out = runCli(["chat", "--prompt", "hi", "--turns", "0"], baseEnv());
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("--turns: must be a positive integer"));
});

test("S7 e2e: equals-form --turns over the cap exits 2 naming MAX_TURNS", () => {
  const out = runCli(["chat", "--prompt=hi", "--turns=2"], baseEnv());
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("MAX_TURNS"));
});

test("S7 e2e: prompt over the token cap exits 2 naming MAX_TOKENS (UC2)", () => {
  const out = runCli(["chat", "--prompt", `x${"y".repeat(300)}`], baseEnv());
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("MAX_TOKENS"));
});

test("S7 e2e: DRAFT guardrail version exits 2 naming GUARDRAIL_VERSION", () => {
  const out = runCli(
    ["chat", "--prompt", "hi"],
    baseEnv({ GUARDRAIL_VERSION: "DRAFT" }),
  );
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("GUARDRAIL_VERSION"));
});

test("S7 e2e: malformed region exits 2 naming AWS_REGION", () => {
  const out = runCli(
    ["chat", "--prompt", "hi"],
    baseEnv({ AWS_REGION: "not-a-region" }),
  );
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("AWS_REGION"));
});

test("S7 e2e: teardown without --prove exits 2", () => {
  const out = runCli(["teardown"], baseEnv());
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("teardown requires --prove"));
});
