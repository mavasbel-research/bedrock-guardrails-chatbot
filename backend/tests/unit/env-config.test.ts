// Unit: EnvConfigAdapter file/env/allowlist branches (S5/S6, offline).
// Every temp file lives under mkdtempSync and is removed by the test run;
// no AWS, no repo writes, no secrets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DEFAULTS } from "@/core/config";
import { EnvConfigAdapter } from "@/adapters/env_config";

const SNAPSHOT = join(process.cwd(), "config", "model-allowlist.json");

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "env-config-"));
}

function write(dir: string, name: string, text: string): string {
  const full = join(dir, name);
  writeFileSync(full, text);
  return full;
}

function cleanup(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

test("dotenv file: reads values, strips quotes, skips blanks and keyless lines", () => {
  const dir = tempDir();
  try {
    const dotenv = write(
      dir,
      ".env",
      [
        "# comment",
        "",
        "NOEQUALS",
        "=novalue",
        "AWS_REGION=eu-west-1",
        'QUOTED="v 1"',
        "SINGLE='v2'",
        'UNFINISHED="abc',
        "PAIR=a=b",
        "",
      ].join("\n"),
    );
    const adapter = new EnvConfigAdapter({
      env: {},
      dotenvPath: dotenv,
      allowlistPaths: [SNAPSHOT],
      warn: () => {
        throw new Error("no warning expected when .env exists");
      },
    });
    const config = adapter.load();
    assert.equal(config.awsRegion, "eu-west-1");
  } finally {
    cleanup(dir);
  }
});

test("dotenv file: unclosed quote keeps its value verbatim", () => {
  const dir = tempDir();
  try {
    const dotenv = write(dir, ".env", 'K="abc\nAWS_REGION=eu-west-1\n');
    const seen: string[] = [];
    const adapter = new EnvConfigAdapter({
      env: {},
      dotenvPath: dotenv,
      allowlistPaths: [SNAPSHOT],
      warn: (message: string) => {
        seen.push(message);
      },
    });
    const config = adapter.load();
    assert.equal(config.awsRegion, "eu-west-1");
    assert.equal(seen.length, 0);
  } finally {
    cleanup(dir);
  }
});

test("defaults: documented region default is the literal us-east-1", () => {
  const warnings: string[] = [];
  const adapter = new EnvConfigAdapter({
    env: {},
    dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
    allowlistPaths: [SNAPSHOT],
    warn: (message: string) => {
      warnings.push(message);
    },
  });
  const config = adapter.load();
  assert.equal(config.awsRegion, "us-east-1");
});

test("missing dotenv: custom warn fires once and defaults apply", () => {
  const warnings: string[] = [];
  const adapter = new EnvConfigAdapter({
    env: {},
    dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
    allowlistPaths: [SNAPSHOT],
    warn: (message: string) => {
      warnings.push(message);
    },
  });
  const config = adapter.load();
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes("no .env file"));
  assert.equal(config.awsRegion, DEFAULTS.awsRegion);
});

test("missing dotenv: default warn writes to console", () => {
  const original = console.warn;
  const seen: string[] = [];
  console.warn = (message?: unknown) => {
    seen.push(String(message));
  };
  try {
    const adapter = new EnvConfigAdapter({
      env: {},
      dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
      allowlistPaths: [SNAPSHOT],
    });
    const config = adapter.load();
    assert.equal(seen.length, 1);
    assert.ok(seen[0].includes("no .env file"));
    assert.equal(config.awsRegion, DEFAULTS.awsRegion);
  } finally {
    console.warn = original;
  }
});

test("process env: adapter falls back to process.env when no env is given", () => {
  const previous = process.env.AWS_REGION;
  process.env.AWS_REGION = "eu-west-1";
  try {
    const adapter = new EnvConfigAdapter({
      dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
      allowlistPaths: [SNAPSHOT],
    });
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      const config = adapter.load();
      assert.equal(config.awsRegion, "eu-west-1");
    } finally {
      console.warn = originalWarn;
    }
  } finally {
    if (previous === undefined) {
      delete process.env.AWS_REGION;
    } else {
      process.env.AWS_REGION = previous;
    }
  }
});

test("precedence: process env wins, empty process env keeps the file value", () => {
  const dir = tempDir();
  try {
    const dotenv = write(
      dir,
      ".env",
      "AWS_REGION=eu-west-1\nBUDGET_NAME=file-budget\n",
    );
    const adapter = new EnvConfigAdapter({
      env: { AWS_REGION: "ap-south-1", BUDGET_NAME: "", GHOST_KEY: undefined },
      dotenvPath: dotenv,
      allowlistPaths: [SNAPSHOT],
    });
    const config = adapter.load();
    assert.equal(config.awsRegion, "ap-south-1");
    assert.equal(config.budgetName, "file-budget");
  } finally {
    cleanup(dir);
  }
});

test("defaults: no options reads the repo snapshot with the default dotenv path", () => {
  const original = console.warn;
  console.warn = () => {};
  try {
    const adapter = new EnvConfigAdapter({ env: {} });
    const config = adapter.load();
    assert.equal(config.awsRegion, DEFAULTS.awsRegion);
    assert.equal(config.bedrockModelId, "amazon.nova-micro-v1:0");
  } finally {
    console.warn = original;
  }
});

test("allowlist: legacy models shape and non-string entries are filtered", () => {
  const dir = tempDir();
  try {
    const allowlist = write(
      dir,
      "allowlist.json",
      JSON.stringify({
        defaultModel: "model-a",
        models: ["model-a", 42, null, "model-b"],
      }),
    );
    const adapter = new EnvConfigAdapter({
      env: { BEDROCK_MODEL_ID: "model-b" },
      dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
      allowlistPaths: [allowlist],
    });
    const config = adapter.load();
    assert.equal(config.bedrockModelId, "model-b");
  } finally {
    cleanup(dir);
  }
});

test("allowlist: non-string default model falls back to the default", () => {
  const dir = tempDir();
  try {
    const allowlist = write(
      dir,
      "allowlist.json",
      JSON.stringify({ defaultModel: 42, textModels: [] }),
    );
    const adapter = new EnvConfigAdapter({
      env: {},
      dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
      allowlistPaths: [allowlist],
    });
    const config = adapter.load();
    assert.equal(config.bedrockModelId, DEFAULTS.bedrockModelId);
  } finally {
    cleanup(dir);
  }
});

test("allowlist: invalid JSON falls through to the next candidate", () => {
  const dir = tempDir();
  try {
    const bad = write(dir, "bad.json", "{not json");
    const adapter = new EnvConfigAdapter({
      env: {},
      dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
      allowlistPaths: [bad, SNAPSHOT],
    });
    const config = adapter.load();
    assert.equal(config.bedrockModelId, "amazon.nova-micro-v1:0");
  } finally {
    cleanup(dir);
  }
});

test("allowlist: missing first candidate falls through to the next", () => {
  const adapter = new EnvConfigAdapter({
    env: {},
    dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
    allowlistPaths: [join(tmpdir(), "env-config-nope.json"), SNAPSHOT],
  });
  const config = adapter.load();
  assert.equal(config.bedrockModelId, "amazon.nova-micro-v1:0");
});

test("allowlist: empty object shape skips membership entirely", () => {
  const dir = tempDir();
  try {
    const allowlist = write(dir, "allowlist.json", JSON.stringify({}));
    const adapter = new EnvConfigAdapter({
      env: { BEDROCK_MODEL_ID: "custom-model-7" },
      dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
      allowlistPaths: [allowlist],
    });
    const config = adapter.load();
    assert.equal(config.bedrockModelId, "custom-model-7");
  } finally {
    cleanup(dir);
  }
});

test("allowlist: empty path list yields the empty fallback with default source", () => {
  const adapter = new EnvConfigAdapter({
    env: { BEDROCK_MODEL_ID: "custom-model-9" },
    dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
    allowlistPaths: [],
  });
  const config = adapter.load();
  assert.equal(config.bedrockModelId, "custom-model-9");
});

test("allowlist: no readable candidate yields the empty fallback", () => {
  const adapter = new EnvConfigAdapter({
    env: { BEDROCK_MODEL_ID: "custom-model-9" },
    dotenvPath: join(tmpdir(), "env-config-missing-dotenv"),
    allowlistPaths: [join(tmpdir(), "env-config-nope.json")],
  });
  const config = adapter.load();
  assert.equal(config.bedrockModelId, "custom-model-9");
});
