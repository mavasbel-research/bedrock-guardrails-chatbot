// E2E offline for sessions through the real composition root
// (src/server/index.ts as a subprocess on a free loopback port, real
// node:sqlite temp file, AWS credentials stripped). Zero AWS calls. Covers
// UC7-UC10 negatives, caps, dependencies and startup refusals.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { SqliteSessionAdapter } from "@/adapters/sqlite_sessions";
import {
  call,
  freePort,
  spawnServer,
  startServer,
  stopServer,
} from "./server-harness.ts";

const SCRATCH = mkdtempSync(join(tmpdir(), "session-offline-e2e-"));
const DB_DIR = join(SCRATCH, "db");
let counter = 0;

after(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

function env(
  port: number,
  overrides: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  counter += 1;
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith("AWS_") || key === "HOST" || key === "PORT") {
      continue;
    }
    clean[key] = value;
  }
  return {
    ...clean,
    AWS_CONFIG_FILE: join(SCRATCH, "missing-aws-config"),
    AWS_SHARED_CREDENTIALS_FILE: join(SCRATCH, "missing-aws-credentials"),
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_REGION: "us-east-1",
    BEDROCK_MODEL_ID: "amazon.nova-micro-v1:0",
    GUARDRAIL_ID: "95xday5c95ho",
    GUARDRAIL_VERSION: "1",
    MAX_TURNS: "3",
    MAX_TOKENS: "512",
    HOST: "127.0.0.1",
    PORT: String(port),
    SESSION_DB_PATH: join(DB_DIR, `sessions-${counter}.db`),
    ...overrides,
  };
}

function rowCounts(dbPath: string, id: string): { s: number; t: number } {
  const db = new DatabaseSync(dbPath);
  try {
    const s = db
      .prepare("SELECT COUNT(*) AS n FROM sessions WHERE id = ?")
      .get(id) as { n: number };
    const t = db
      .prepare("SELECT COUNT(*) AS n FROM turns WHERE session_id = ?")
      .get(id) as { n: number };
    return { s: Number(s.n), t: Number(t.n) };
  } finally {
    db.close();
  }
}

function body(text: string): Record<string, unknown> {
  return JSON.parse(text) as Record<string, unknown>;
}

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UNKNOWN = "33333333-3333-4333-8333-333333333333";

test("UC7 negative e2e: empty prompt rejected 400 naming prompt, zero rows", async () => {
  const serverEnv = env(await freePort());
  const server = await startServer(serverEnv);
  try {
    for (const payload of [{ prompt: "" }, { prompt: "   " }, {}]) {
      const res = await call(
        server.port,
        "POST",
        "/api/sessions",
        JSON.stringify(payload),
      );
      assert.equal(res.status, 400);
      const error = body(res.text);
      assert.equal(error["code"], "BAD_INPUT");
      assert.equal(error["key"], "prompt");
    }
    const db = new DatabaseSync(String(serverEnv["SESSION_DB_PATH"]));
    const rows = db.prepare("SELECT COUNT(*) AS n FROM sessions").get() as {
      n: number;
    };
    db.close();
    assert.equal(Number(rows.n), 0);
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("UC7 negative e2e: over MAX_TOKENS rejected 400, zero rows", async () => {
  const serverEnv = env(await freePort());
  const server = await startServer(serverEnv);
  try {
    const res = await call(
      server.port,
      "POST",
      "/api/sessions",
      JSON.stringify({ prompt: "x".repeat(2100) }),
    );
    assert.equal(res.status, 400);
    const error = body(res.text);
    assert.equal(error["key"], "MAX_TOKENS");
    const db = new DatabaseSync(String(serverEnv["SESSION_DB_PATH"]));
    const rows = db.prepare("SELECT COUNT(*) AS n FROM turns").get() as {
      n: number;
    };
    db.close();
    assert.equal(Number(rows.n), 0);
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("UC7 negative e2e: dependency failure without credentials is 502 exit 3, zero rows", async () => {
  const serverEnv = env(await freePort());
  const server = await startServer(serverEnv);
  try {
    const res = await call(
      server.port,
      "POST",
      "/api/sessions",
      JSON.stringify({ prompt: "Hello" }),
    );
    assert.equal(res.status, 502);
    const error = body(res.text);
    assert.equal(error["code"], "DEPENDENCY_ERROR");
    assert.equal(error["exitCode"], 3);
    const db = new DatabaseSync(String(serverEnv["SESSION_DB_PATH"]));
    const rows = db.prepare("SELECT COUNT(*) AS n FROM sessions").get() as {
      n: number;
    };
    db.close();
    assert.equal(Number(rows.n), 0);
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("UC8 negative e2e: unknown id is 404 NOT_FOUND with message session not found", async () => {
  const server = await startServer(env(await freePort()));
  try {
    const res = await call(server.port, "GET", `/api/sessions/${UNKNOWN}`);
    assert.equal(res.status, 404);
    assert.deepEqual(body(res.text), {
      code: "NOT_FOUND",
      message: `session not found: ${UNKNOWN}`,
      exitCode: 2,
    });
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("UC9 negative e2e: session at MAX_TURNS rejected 400 naming MAX_TURNS, zero calls", async () => {
  const serverEnv = env(await freePort());
  const dbPath = String(serverEnv["SESSION_DB_PATH"]);
  const adapter = new SqliteSessionAdapter(dbPath, {
    now: () => "2026-12-20T20:30:00.000Z",
    newId: () => ID,
  });
  await adapter.create({
    title: "t",
    firstTurn: {
      prompt: "one",
      reply: "r1",
      classification: "safe",
      stopReason: "end_turn",
    },
  });
  for (const seq of [2, 3]) {
    await adapter.appendTurn(ID, {
      prompt: `p${seq}`,
      reply: `r${seq}`,
      classification: "safe",
      stopReason: "end_turn",
    });
  }
  adapter.close();
  const server = await startServer(serverEnv);
  try {
    const res = await call(
      server.port,
      "POST",
      `/api/sessions/${ID}/messages`,
      JSON.stringify({ prompt: "fourth" }),
    );
    assert.equal(res.status, 400);
    assert.equal(body(res.text)["key"], "MAX_TURNS");
    assert.match(String(body(res.text)["message"]), /exceeds cap of 3/);
    assert.deepEqual(rowCounts(dbPath, ID), { s: 1, t: 3 });
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("UC9 negative e2e: unknown id rejected 404 NOT_FOUND, zero rows", async () => {
  const serverEnv = env(await freePort());
  const server = await startServer(serverEnv);
  try {
    const res = await call(
      server.port,
      "POST",
      `/api/sessions/${UNKNOWN}/messages`,
      JSON.stringify({ prompt: "hello" }),
    );
    assert.equal(res.status, 404);
    assert.equal(body(res.text)["code"], "NOT_FOUND");
    const db = new DatabaseSync(String(serverEnv["SESSION_DB_PATH"]));
    const rows = db.prepare("SELECT COUNT(*) AS n FROM turns").get() as {
      n: number;
    };
    db.close();
    assert.equal(Number(rows.n), 0);
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("UC9 negative e2e: over MAX_TOKENS rejected 400 naming MAX_TOKENS, zero rows", async () => {
  const serverEnv = env(await freePort());
  const dbPath = String(serverEnv["SESSION_DB_PATH"]);
  const adapter = new SqliteSessionAdapter(dbPath, { newId: () => ID });
  await adapter.create({
    title: "t",
    firstTurn: {
      prompt: "one",
      reply: "r1",
      classification: "safe",
      stopReason: "end_turn",
    },
  });
  adapter.close();
  const server = await startServer(serverEnv);
  try {
    const res = await call(
      server.port,
      "POST",
      `/api/sessions/${ID}/messages`,
      JSON.stringify({ prompt: "x".repeat(2100) }),
    );
    assert.equal(res.status, 400);
    assert.equal(body(res.text)["key"], "MAX_TOKENS");
    assert.deepEqual(rowCounts(dbPath, ID), { s: 1, t: 1 });
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("UC9 negative e2e: dependency failure is 502 exit 3, session unchanged", async () => {
  const serverEnv = env(await freePort());
  const dbPath = String(serverEnv["SESSION_DB_PATH"]);
  const adapter = new SqliteSessionAdapter(dbPath, {
    now: () => "2026-12-20T20:30:00.000Z",
    newId: () => ID,
  });
  await adapter.create({
    title: "t",
    firstTurn: {
      prompt: "one",
      reply: "r1",
      classification: "safe",
      stopReason: "end_turn",
    },
  });
  adapter.close();
  const before = rowCounts(dbPath, ID);
  const server = await startServer(serverEnv);
  try {
    const res = await call(
      server.port,
      "POST",
      `/api/sessions/${ID}/messages`,
      JSON.stringify({ prompt: "second" }),
    );
    assert.equal(res.status, 502);
    assert.equal(body(res.text)["exitCode"], 3);
    assert.deepEqual(rowCounts(dbPath, ID), before);
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("UC10 negative e2e: delete unknown id is 404 NOT_FOUND, store unchanged", async () => {
  const serverEnv = env(await freePort());
  const dbPath = String(serverEnv["SESSION_DB_PATH"]);
  const adapter = new SqliteSessionAdapter(dbPath, { newId: () => ID });
  await adapter.create({
    title: "t",
    firstTurn: {
      prompt: "one",
      reply: "r1",
      classification: "safe",
      stopReason: "end_turn",
    },
  });
  adapter.close();
  const before = rowCounts(dbPath, ID);
  const server = await startServer(serverEnv);
  try {
    const res = await call(server.port, "DELETE", `/api/sessions/${UNKNOWN}`);
    assert.equal(res.status, 404);
    assert.equal(body(res.text)["code"], "NOT_FOUND");
    assert.deepEqual(rowCounts(dbPath, ID), before);
  } finally {
    assert.equal(await stopServer(server), 0);
  }
});

test("startup e2e: unwritable session store path exits 3 naming session store unavailable", async () => {
  const blocker = join(SCRATCH, "blocker-file");
  writeFileSync(blocker, "not a dir");
  const port = await freePort();
  const startupEnv = env(port, {
    SESSION_DB_PATH: join(blocker, "sessions.db"),
  });
  const child = spawnServer(startupEnv);
  const code = await child.exited;
  const stderr = child.stderr();
  assert.equal(code, 3);
  assert.ok(stderr.includes("session store unavailable"));
  assert.ok(stderr.includes(blocker));
});
