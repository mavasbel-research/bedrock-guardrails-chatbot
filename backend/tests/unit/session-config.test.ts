// Unit: SESSION_DB_PATH and WEB_DIST_DIR config keys.
// Defaults, explicit values, empty-string fallback, and NUL rejection.
import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULTS, load_config } from "@/core/config";
import { CliError, type ModelAllowlist } from "@/core/ports";

const EMPTY_ALLOWLIST: ModelAllowlist = { defaultModel: "", textModels: [] };

function failsWithKey(fn: () => unknown, key: string): void {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof CliError, "expected a CliError");
    assert.equal(error.exitCode, 2);
    assert.equal(error.key, key);
    assert.ok(error.message.includes(key));
    return;
  }
  assert.fail(`expected failure naming ${key}`);
}

test("SESSION_DB_PATH: defaults to store/sessions.db", () => {
  const config = load_config({}, EMPTY_ALLOWLIST);
  assert.equal(config.sessionDbPath, DEFAULTS.sessionDbPath);
  assert.equal(config.sessionDbPath, "store/sessions.db");
});

test("WEB_DIST_DIR: defaults to ../frontend/dist", () => {
  const config = load_config({}, EMPTY_ALLOWLIST);
  assert.equal(config.webDistDir, DEFAULTS.webDistDir);
  assert.equal(config.webDistDir, "../frontend/dist");
});

test("both keys: empty string falls back to the default", () => {
  const config = load_config(
    { SESSION_DB_PATH: "", WEB_DIST_DIR: "" },
    EMPTY_ALLOWLIST,
  );
  assert.equal(config.sessionDbPath, "store/sessions.db");
  assert.equal(config.webDistDir, "../frontend/dist");
});

test("both keys: explicit values are kept verbatim", () => {
  const config = load_config(
    {
      SESSION_DB_PATH: "/tmp/a dir/sessions.db",
      WEB_DIST_DIR: "../built dist",
    },
    EMPTY_ALLOWLIST,
  );
  assert.equal(config.sessionDbPath, "/tmp/a dir/sessions.db");
  assert.equal(config.webDistDir, "../built dist");
});

test("SESSION_DB_PATH: a NUL byte is rejected with badInput naming the key", () => {
  failsWithKey(
    () => load_config({ SESSION_DB_PATH: "a\0b" }, EMPTY_ALLOWLIST),
    "SESSION_DB_PATH",
  );
});

test("WEB_DIST_DIR: a NUL byte is rejected with badInput naming the key", () => {
  failsWithKey(
    () => load_config({ WEB_DIST_DIR: "a\0b" }, EMPTY_ALLOWLIST),
    "WEB_DIST_DIR",
  );
});
