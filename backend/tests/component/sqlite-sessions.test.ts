// Component: SqliteSessionAdapter implements SessionPort (provider contract).
// Real node:sqlite file per test; direct SQL checks committed state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { SqliteSessionAdapter } from "@/adapters/sqlite_sessions";
import type { TurnClassification } from "@/core/ports";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const ID_C = "33333333-3333-4333-8333-333333333333";
const T0 = "2026-12-20T20:30:00.000Z";
const T1 = "2026-12-20T20:31:00.000Z";

function withDb(
  work: (ctx: { path: string; dir: string }) => Promise<void> | void,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "sessions-store-"));
  const path = join(dir, "sessions.db");
  return Promise.resolve(work({ path, dir })).finally(() => {
    rmSync(dir, { recursive: true, force: true });
  });
}

function firstTurn(
  prompt = "hello",
  overrides: Partial<{
    reply: string | null;
    classification: TurnClassification;
    stopReason: string;
  }> = {},
) {
  return {
    prompt,
    reply: "hi there",
    classification: "safe" as TurnClassification,
    stopReason: "end_turn",
    ...overrides,
  };
}

test("create: returns full SessionRecord with adapter-assigned id, seq 1 and one timestamp", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => ID_A,
    });
    const record = await adapter.create({
      title: "hello",
      firstTurn: firstTurn(),
    });
    assert.deepEqual(record, {
      id: ID_A,
      title: "hello",
      createdAt: T0,
      updatedAt: T0,
      turnCount: 1,
      turns: [
        {
          seq: 1,
          prompt: "hello",
          reply: "hi there",
          classification: "safe",
          stopReason: "end_turn",
          createdAt: T0,
        },
      ],
    });
    adapter.close();
  });
});

test("create: blocked classification stores reply as NULL even when text is passed", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => ID_A,
    });
    const record = await adapter.create({
      title: "denied",
      firstTurn: firstTurn("denied", {
        classification: "blocked",
        reply: "should be dropped",
        stopReason: "guardrail_intervened",
      }),
    });
    assert.equal(record.turns[0].reply, null);
    assert.equal(record.turns[0].classification, "blocked");
    adapter.close();
  });
});

test("create: a store error rolls back the session row (no partial session)", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => ID_A,
    });
    await assert.rejects(
      adapter.create({
        title: "bad",
        firstTurn: firstTurn("p", {
          classification: "bogus" as TurnClassification,
        }),
      }),
    );
    const raw = new DatabaseSync(path);
    const sessions = raw
      .prepare("SELECT COUNT(*) AS n FROM sessions")
      .get() as {
      n: number;
    };
    const turns = raw.prepare("SELECT COUNT(*) AS n FROM turns").get() as {
      n: number;
    };
    assert.equal(sessions.n, 0);
    assert.equal(turns.n, 0);
    raw.close();
    adapter.close();
  });
});

test("open: CREATE TABLE IF NOT EXISTS is idempotent and keeps existing rows", async () => {
  await withDb(async ({ path }) => {
    const first = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => ID_A,
    });
    await first.create({ title: "kept", firstTurn: firstTurn() });
    first.close();
    const reopened = new SqliteSessionAdapter(path, {
      now: () => T1,
      newId: () => ID_B,
    });
    const record = await reopened.get(ID_A);
    assert.ok(record !== null);
    assert.equal(record.title, "kept");
    reopened.close();
  });
});

test("foreign_keys pragma is ON and integrity_check is ok", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => ID_A,
    });
    adapter.close();
    const raw = new DatabaseSync(path);
    const fk = raw.prepare("PRAGMA foreign_keys").get() as {
      foreign_keys: number;
    };
    const integrity = raw.prepare("PRAGMA integrity_check").get() as {
      integrity_check: string;
    };
    assert.equal(fk.foreign_keys, 1);
    assert.equal(integrity.integrity_check, "ok");
    raw.close();
  });
});

test("store constraints: orphan turn, invalid classification and duplicate seq are rejected", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => ID_A,
    });
    await adapter.create({ title: "seed", firstTurn: firstTurn() });
    adapter.close();
    const raw = new DatabaseSync(path);
    raw.exec("PRAGMA foreign_keys = ON;");
    assert.throws(() =>
      raw
        .prepare(
          "INSERT INTO turns (session_id, seq, prompt, reply, classification, stop_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run("missing", 1, "p", "r", "safe", "end_turn", T0),
    );
    assert.throws(() =>
      raw
        .prepare(
          "INSERT INTO turns (session_id, seq, prompt, reply, classification, stop_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(ID_A, 2, "p", "r", "bogus", "end_turn", T0),
    );
    assert.throws(() =>
      raw
        .prepare(
          "INSERT INTO turns (session_id, seq, prompt, reply, classification, stop_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(ID_A, 1, "p", "r", "safe", "end_turn", T0),
    );
    raw.close();
  });
});

test("get: known id returns full record with turns in seq order; unknown returns null", async () => {
  await withDb(async ({ path }) => {
    let clock = T0;
    const adapter = new SqliteSessionAdapter(path, {
      now: () => clock,
      newId: () => ID_A,
    });
    await adapter.create({ title: "one", firstTurn: firstTurn("p1") });
    clock = T1;
    await adapter.appendTurn(ID_A, firstTurn("p2", { reply: "r2" }));
    const record = await adapter.get(ID_A);
    assert.ok(record !== null);
    assert.deepEqual(
      record.turns.map((turn) => turn.seq),
      [1, 2],
    );
    assert.deepEqual(
      record.turns.map((turn) => turn.prompt),
      ["p1", "p2"],
    );
    assert.equal(record.turnCount, 2);
    assert.equal(await adapter.get(ID_B), null);
    adapter.close();
  });
});

test("list: orders by updatedAt DESC then id ASC and returns exact summary keys", async () => {
  await withDb(async ({ path }) => {
    let clock = T0;
    let nextId = ID_C;
    const adapter = new SqliteSessionAdapter(path, {
      now: () => clock,
      newId: () => nextId,
    });
    await adapter.create({ title: "c-older", firstTurn: firstTurn() });
    clock = T1;
    nextId = ID_A;
    await adapter.create({ title: "a-newer", firstTurn: firstTurn() });
    nextId = ID_B;
    await adapter.create({ title: "b-tie", firstTurn: firstTurn() });
    const list = await adapter.list();
    assert.deepEqual(
      list.map((item) => item.id),
      [ID_A, ID_B, ID_C],
    );
    assert.deepEqual(list[0], {
      id: ID_A,
      title: "a-newer",
      createdAt: T1,
      updatedAt: T1,
      turnCount: 1,
    });
    adapter.close();
  });
});

test("list: empty store returns empty array", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path);
    assert.deepEqual(await adapter.list(), []);
    adapter.close();
  });
});

test("appendTurn: unknown session returns null and inserts nothing", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path);
    const result = await adapter.appendTurn(
      ID_B,
      firstTurn("p", { reply: "r" }),
    );
    assert.equal(result, null);
    adapter.close();
    const raw = new DatabaseSync(path);
    const turns = raw.prepare("SELECT COUNT(*) AS n FROM turns").get() as {
      n: number;
    };
    assert.equal(turns.n, 0);
    raw.close();
  });
});

test("appendTurn: gives seq max+1, advances updatedAt, keeps masked text verbatim and blocked reply null", async () => {
  await withDb(async ({ path }) => {
    let clock = T0;
    const adapter = new SqliteSessionAdapter(path, {
      now: () => clock,
      newId: () => ID_A,
    });
    await adapter.create({ title: "t", firstTurn: firstTurn("p1") });
    clock = T1;
    const second = await adapter.appendTurn(
      ID_A,
      firstTurn("p2", {
        reply: "Contact {EMAIL} or {PHONE}",
        classification: "masked",
      }),
    );
    assert.ok(second !== null);
    assert.equal(second.updatedAt, T1);
    assert.equal(second.turns[1].seq, 2);
    assert.equal(second.turns[1].reply, "Contact {EMAIL} or {PHONE}");
    const third = await adapter.appendTurn(
      ID_A,
      firstTurn("p3", {
        reply: "dropped",
        classification: "blocked",
        stopReason: "guardrail_intervened",
      }),
    );
    assert.ok(third !== null);
    assert.equal(third.turns[2].seq, 3);
    assert.equal(third.turns[2].reply, null);
    assert.equal(third.turnCount, 3);
    adapter.close();
  });
});

test("appendTurn: sequential concurrent calls produce contiguous unique seq numbers", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path, {
      now: () => T1,
      newId: () => ID_A,
    });
    await adapter.create({ title: "t", firstTurn: firstTurn("p1") });
    await Promise.all([
      adapter.appendTurn(ID_A, firstTurn("p2")),
      adapter.appendTurn(ID_A, firstTurn("p3")),
      adapter.appendTurn(ID_A, firstTurn("p4")),
    ]);
    const record = await adapter.get(ID_A);
    assert.ok(record !== null);
    assert.deepEqual(
      record.turns.map((turn) => turn.seq),
      [1, 2, 3, 4],
    );
    adapter.close();
  });
});

test("delete: removes session and its turns by cascade, second delete returns false", async () => {
  await withDb(async ({ path }) => {
    let nextId = ID_A;
    const adapter = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => nextId,
    });
    await adapter.create({ title: "a", firstTurn: firstTurn() });
    await adapter.appendTurn(ID_A, firstTurn("p2"));
    nextId = ID_B;
    await adapter.create({ title: "b", firstTurn: firstTurn() });
    assert.equal(await adapter.delete(ID_A), true);
    assert.equal(await adapter.get(ID_A), null);
    assert.equal(await adapter.delete(ID_A), false);
    const remaining = await adapter.list();
    assert.deepEqual(
      remaining.map((item) => item.id),
      [ID_B],
    );
    adapter.close();
    const raw = new DatabaseSync(path);
    const orphan = raw
      .prepare("SELECT COUNT(*) AS n FROM turns WHERE session_id = ?")
      .get(ID_A) as { n: number };
    assert.equal(orphan.n, 0);
    const kept = raw
      .prepare("SELECT COUNT(*) AS n FROM turns WHERE session_id = ?")
      .get(ID_B) as { n: number };
    assert.equal(kept.n, 1);
    raw.close();
  });
});

test("open: creates a missing parent directory and schema; :memory: works without filesystem", async () => {
  await withDb(async ({ dir }) => {
    const nested = join(dir, "deep", "store", "sessions.db");
    const adapter = new SqliteSessionAdapter(nested, {
      now: () => T0,
      newId: () => ID_A,
    });
    const record = await adapter.create({ title: "x", firstTurn: firstTurn() });
    assert.equal(record.id, ID_A);
    adapter.close();
    const raw = new DatabaseSync(nested);
    const names = raw
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all() as unknown as { name: string }[];
    assert.deepEqual(
      names.map((row) => row.name),
      ["sessions", "turns"],
    );
    raw.close();
  });
  const memory = new SqliteSessionAdapter(":memory:");
  assert.deepEqual(await memory.list(), []);
  memory.close();
});

test("open: unwritable path (parent is a regular file) throws CliError 3 naming the path", async () => {
  await withDb(async ({ dir }) => {
    const blocker = join(dir, "blocker");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(blocker, "x");
    const path = join(blocker, "sessions.db");
    assert.throws(
      () => new SqliteSessionAdapter(path),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal((error as { exitCode?: number }).exitCode, 3);
        assert.ok(error.message.includes(path));
        return true;
      },
    );
  });
});

test("privacy: blocked reply is NULL and masked placeholders contain no raw PII bytes in the DB file", async () => {
  await withDb(async ({ path }) => {
    const adapter = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => ID_A,
    });
    await adapter.create({
      title: "pii",
      firstTurn: firstTurn("mask my contact", {
        classification: "masked",
        reply: "Contact {EMAIL} or {PHONE}",
      }),
    });
    const record = await adapter.get(ID_A);
    assert.ok(record !== null);
    assert.equal(record.turns[0].reply, "Contact {EMAIL} or {PHONE}");
    adapter.close();
    const { readFileSync } = await import("node:fs");
    const bytes = readFileSync(path).toString("latin1");
    assert.ok(!bytes.includes("jane@example.com"));
    assert.ok(bytes.includes("{EMAIL}"));
  });
});

test("rename persists across reopen and leaves turns untouched", async () => {
  await withDb(async ({ path }) => {
    const first = new SqliteSessionAdapter(path, {
      now: () => T0,
      newId: () => ID_A,
    });
    await first.create({ title: "Old", firstTurn: firstTurn() });
    first.close();
    const second = new SqliteSessionAdapter(path, {
      now: () => T1,
      newId: () => ID_B,
    });
    const renamed = await second.rename(ID_A, "Persisted rename");
    assert.equal(renamed?.title, "Persisted rename");
    assert.equal(renamed?.updatedAt, T1);
    assert.equal(renamed?.createdAt, T0);
    assert.equal(renamed?.turnCount, 1);
    assert.equal(renamed?.turns[0].prompt, "hello");
    assert.equal(await second.rename(ID_C, "Missing"), null);
    second.close();
    const raw = new DatabaseSync(path);
    const row = raw
      .prepare("SELECT title, updated_at FROM sessions WHERE id = ?")
      .get(ID_A) as { title: string; updated_at: string };
    assert.deepEqual({ ...row }, { title: "Persisted rename", updated_at: T1 });
    raw.close();
  });
});
