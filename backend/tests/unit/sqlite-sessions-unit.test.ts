// Unit: SqliteSessionAdapter behaviour over an in-memory node:sqlite
// database (in-process, no files, no network, no AWS).
import { test } from "node:test";
import assert from "node:assert/strict";

import { SqliteSessionAdapter } from "@/adapters/sqlite_sessions";
import type { TurnClassification } from "@/core/ports";

const ID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T0 = "2026-12-20T20:30:00.000Z";
const T1 = "2026-12-20T20:31:00.000Z";

function firstTurn(
  overrides: Partial<{
    prompt: string;
    reply: string | null;
    classification: TurnClassification;
    stopReason: string;
  }> = {},
): {
  prompt: string;
  reply: string | null;
  classification: TurnClassification;
  stopReason: string;
} {
  return {
    prompt: "hello",
    reply: "hi",
    classification: "safe",
    stopReason: "end_turn",
    ...overrides,
  };
}

test("default options generate uuid ids and ISO timestamps", async () => {
  const adapter = new SqliteSessionAdapter(":memory:");
  const record = await adapter.create({
    title: "t",
    firstTurn: firstTurn(),
  });
  assert.match(
    record.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.equal(record.createdAt, record.updatedAt);
  assert.ok(!Number.isNaN(Date.parse(record.createdAt)));
  assert.equal(record.turnCount, 1);
  assert.equal(record.turns.length, 1);
  adapter.close();
});

test("list orders by updatedAt DESC then id ASC and counts turns", async () => {
  let now = T0;
  let nextId = ID_B;
  const adapter = new SqliteSessionAdapter(":memory:", {
    now: () => now,
    newId: () => {
      const id = nextId;
      nextId = ID_A;
      return id;
    },
  });
  await adapter.create({ title: "b", firstTurn: firstTurn() });
  await adapter.create({ title: "a", firstTurn: firstTurn() });
  assert.deepEqual(
    (await adapter.list()).map((s) => [s.id, s.updatedAt, s.turnCount]),
    [
      [ID_A, T0, 1],
      [ID_B, T0, 1],
    ],
  );
  now = T1;
  await adapter.appendTurn(ID_A, firstTurn({ prompt: "two" }));
  assert.deepEqual(
    (await adapter.list()).map((s) => [s.id, s.updatedAt, s.turnCount]),
    [
      [ID_A, T1, 2],
      [ID_B, T0, 1],
    ],
  );
  adapter.close();
});

test("create forces blocked reply to null", async () => {
  const adapter = new SqliteSessionAdapter(":memory:", {
    now: () => T0,
    newId: () => ID_A,
  });
  const record = await adapter.create({
    title: "b",
    firstTurn: firstTurn({
      reply: "raw secret",
      classification: "blocked",
      stopReason: "guardrail_intervened",
    }),
  });
  assert.equal(record.turns[0].reply, null);
  const got = await adapter.get(ID_A);
  assert.equal(got?.turns[0].reply, null);
  assert.equal(got?.turns[0].classification, "blocked");
  adapter.close();
});

test("get returns null for unknown and full record for known", async () => {
  const adapter = new SqliteSessionAdapter(":memory:", {
    now: () => T0,
    newId: () => ID_A,
  });
  assert.equal(await adapter.get(ID_A), null);
  await adapter.create({ title: "t", firstTurn: firstTurn() });
  const record = await adapter.get(ID_A);
  assert.deepEqual(record, {
    id: ID_A,
    title: "t",
    createdAt: T0,
    updatedAt: T0,
    turnCount: 1,
    turns: [
      {
        seq: 1,
        prompt: "hello",
        reply: "hi",
        classification: "safe",
        stopReason: "end_turn",
        createdAt: T0,
      },
    ],
  });
  adapter.close();
});

test("appendTurn unknown session returns null without inserting", async () => {
  const adapter = new SqliteSessionAdapter(":memory:", {
    now: () => T0,
    newId: () => ID_A,
  });
  assert.equal(await adapter.appendTurn("missing", firstTurn()), null);
  adapter.close();
});

test("appendTurn forces blocked reply null and advances seq/updatedAt", async () => {
  let now = T0;
  const adapter = new SqliteSessionAdapter(":memory:", {
    now: () => now,
    newId: () => ID_A,
  });
  await adapter.create({ title: "t", firstTurn: firstTurn() });
  now = T1;
  const updated = await adapter.appendTurn(ID_A, {
    prompt: "denied",
    reply: "raw denied",
    classification: "blocked",
    stopReason: "guardrail_intervened",
  });
  assert.equal(updated?.updatedAt, T1);
  assert.equal(updated?.turnCount, 2);
  assert.equal(updated?.turns[1].seq, 2);
  assert.equal(updated?.turns[1].reply, null);
  adapter.close();
});

test("delete returns false for unknown and true once, cascading turns", async () => {
  const adapter = new SqliteSessionAdapter(":memory:", {
    now: () => T0,
    newId: () => ID_A,
  });
  assert.equal(await adapter.delete(ID_A), false);
  await adapter.create({ title: "t", firstTurn: firstTurn() });
  assert.equal(await adapter.delete(ID_A), true);
  assert.equal(await adapter.delete(ID_A), false);
  assert.equal(await adapter.get(ID_A), null);
  assert.deepEqual(await adapter.list(), []);
  adapter.close();
});

test("transaction rolls back and rethrows on a constraint failure", async () => {
  const adapter = new SqliteSessionAdapter(":memory:", {
    now: () => T0,
    newId: () => ID_A,
  });
  await assert.rejects(
    adapter.create({
      title: "t",
      firstTurn: firstTurn({
        classification: "bogus" as TurnClassification,
      }),
    }),
  );
  assert.deepEqual(await adapter.list(), []);
  adapter.close();
});

test("rename updates title and updatedAt, keeps turns, and returns null when unknown", async () => {
  let now = T0;
  const adapter = new SqliteSessionAdapter(":memory:", {
    now: () => now,
    newId: () => ID_A,
  });
  assert.equal(await adapter.rename(ID_A, "Nope"), null);
  await adapter.create({ title: "Old", firstTurn: firstTurn() });
  now = T1;
  const renamed = await adapter.rename(ID_A, "New title");
  assert.deepEqual(renamed, {
    id: ID_A,
    title: "New title",
    createdAt: T0,
    updatedAt: T1,
    turnCount: 1,
    turns: [
      {
        seq: 1,
        prompt: "hello",
        reply: "hi",
        classification: "safe",
        stopReason: "end_turn",
        createdAt: T0,
      },
    ],
  });
  assert.deepEqual(await adapter.list(), [
    {
      id: ID_A,
      title: "New title",
      createdAt: T0,
      updatedAt: T1,
      turnCount: 1,
    },
  ]);
  adapter.close();
});
