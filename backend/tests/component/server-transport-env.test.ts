// Component: transport env merge (readTransportEnv in server/transport.ts)
// with a real temp .env file plus process.env overrides — zero AWS calls.
// The pure explicit-env paths stay in tests/unit/server-errors-transport.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

import { CliError } from "@/core/ports";
import { resolveTransport } from "@/server/transport";

const MERGED_KEYS = ["HOST", "PORT", "ALLOW_NON_LOOPBACK"] as const;

function savedEnv(): Record<string, string | undefined> {
  return {
    HOST: process.env["HOST"],
    PORT: process.env["PORT"],
    ALLOW_NON_LOOPBACK: process.env["ALLOW_NON_LOOPBACK"],
  };
}

function restoreEnv(saved: Record<string, string | undefined>): void {
  for (const key of MERGED_KEYS) {
    if (saved[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = saved[key];
    }
  }
}

function clearMergedEnv(): void {
  for (const key of MERGED_KEYS) {
    delete process.env[key];
  }
}

function writeDotenv(dir: string, text: string): string {
  const file = join(dir, ".env");
  writeFileSync(file, text);
  return file;
}

test("missing dotenv file falls back to defaults", async (t) => {
  const saved = savedEnv();
  clearMergedEnv();
  t.after(() => {
    restoreEnv(saved);
  });
  assert.deepEqual(
    resolveTransport({ dotenvPath: join(tmpdir(), "no-such-dotenv-12345") }),
    { host: "127.0.0.1", port: 3000 },
  );
});

test("dotenv file values resolve when the process env is clear", async (t) => {
  const saved = savedEnv();
  clearMergedEnv();
  const dir = mkdtempSync(join(tmpdir(), "dotenv-file-"));
  t.after(() => {
    restoreEnv(saved);
    rmSync(dir, { recursive: true, force: true });
  });
  const file = writeDotenv(
    dir,
    "# comment line\n\nHOST=127.0.0.2\nPORT=4321\nMALFORMED-LINE\n",
  );
  assert.deepEqual(resolveTransport({ dotenvPath: file }), {
    host: "127.0.0.2",
    port: 4321,
  });
});

test("process env overrides the dotenv file", async (t) => {
  const saved = savedEnv();
  clearMergedEnv();
  const dir = mkdtempSync(join(tmpdir(), "dotenv-override-"));
  t.after(() => {
    restoreEnv(saved);
    rmSync(dir, { recursive: true, force: true });
  });
  const file = writeDotenv(dir, "HOST=127.0.0.3\nPORT=4444\n");
  process.env["PORT"] = "5555";
  assert.deepEqual(resolveTransport({ dotenvPath: file }), {
    host: "127.0.0.3",
    port: 5555,
  });
});

test("dotenv can confirm a non-loopback HOST", async (t) => {
  const saved = savedEnv();
  clearMergedEnv();
  const dir = mkdtempSync(join(tmpdir(), "dotenv-nonloop-"));
  t.after(() => {
    restoreEnv(saved);
    rmSync(dir, { recursive: true, force: true });
  });
  const file = writeDotenv(dir, "HOST=0.0.0.0\nALLOW_NON_LOOPBACK=1\n");
  assert.deepEqual(resolveTransport({ dotenvPath: file }), {
    host: "0.0.0.0",
    port: 3000,
  });
});

test("no-options call merges process env over the missing .env", async (t) => {
  const saved = savedEnv();
  clearMergedEnv();
  t.after(() => {
    restoreEnv(saved);
  });
  process.env["HOST"] = "127.0.0.5";
  process.env["PORT"] = "4567";
  assert.deepEqual(resolveTransport(), { host: "127.0.0.5", port: 4567 });
});

test("no-options call with a bad HOST still exits 2 naming HOST", async (t) => {
  const saved = savedEnv();
  clearMergedEnv();
  t.after(() => {
    restoreEnv(saved);
  });
  process.env["HOST"] = "203.0.113.9";
  try {
    resolveTransport();
  } catch (error) {
    assert.ok(error instanceof CliError);
    assert.equal(error.exitCode, 2);
    assert.equal(error.key, "HOST");
    return;
  }
  assert.fail("expected a non-loopback HOST to be rejected");
});
