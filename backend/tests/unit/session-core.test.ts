// Unit: pure session rules from src/core/session.ts (no I/O).
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  historyWindow,
  isBlocked,
  nextTurnNumber,
  titleFromPrompt,
  validateSessionId,
} from "@/core/session";
import type { TurnRecord } from "@/core/ports";

function turn(seq: number, overrides: Partial<TurnRecord> = {}): TurnRecord {
  return {
    seq,
    prompt: `prompt ${seq}`,
    reply: `reply ${seq}`,
    classification: "safe",
    stopReason: "end_turn",
    createdAt: "2026-12-20T20:30:00.000Z",
    ...overrides,
  };
}

test("titleFromPrompt: plain prompt is returned unchanged", () => {
  assert.equal(titleFromPrompt("Hello"), "Hello");
});

test("titleFromPrompt: tabs and newlines collapse into one space", () => {
  assert.equal(titleFromPrompt("a\t\nb"), "a b");
});

test("titleFromPrompt: leading and trailing spaces are trimmed", () => {
  assert.equal(titleFromPrompt("  a   b  "), "a b");
});

test("titleFromPrompt: whitespace-only prompt becomes empty string", () => {
  assert.equal(titleFromPrompt("   "), "");
});

test("titleFromPrompt: empty prompt becomes empty string", () => {
  assert.equal(titleFromPrompt(""), "");
});

test("titleFromPrompt: exactly 60 characters are kept whole", () => {
  const sixty = "a".repeat(60);
  assert.equal(titleFromPrompt(sixty), sixty);
});

test("titleFromPrompt: 61 characters are cut to 60 without an ellipsis", () => {
  assert.equal(titleFromPrompt("a".repeat(61)), "a".repeat(60));
});

test("nextTurnNumber: no turns gives 1", () => {
  assert.equal(nextTurnNumber([]), 1);
});

test("nextTurnNumber: one turn gives 2", () => {
  assert.equal(nextTurnNumber([turn(1)]), 2);
});

test("nextTurnNumber: three turns give 4", () => {
  assert.equal(nextTurnNumber([turn(1), turn(2), turn(3)]), 4);
});

test("historyWindow: no turns gives no messages", () => {
  assert.deepEqual(historyWindow([], 3), []);
});

test("historyWindow: one safe turn becomes a user/assistant pair", () => {
  assert.deepEqual(historyWindow([turn(1)], 3), [
    { role: "user", text: "prompt 1" },
    { role: "assistant", text: "reply 1" },
  ]);
});

test("historyWindow: masked assistant text is kept verbatim", () => {
  const masked = turn(1, {
    reply: "Contact {EMAIL} or {PHONE}",
    classification: "masked",
  });
  assert.deepEqual(historyWindow([masked], 3), [
    { role: "user", text: "prompt 1" },
    { role: "assistant", text: "Contact {EMAIL} or {PHONE}" },
  ]);
});

test("historyWindow: a blocked turn without reply is skipped", () => {
  const blocked = turn(1, {
    reply: null,
    classification: "blocked",
    stopReason: "guardrail_intervened",
  });
  assert.deepEqual(historyWindow([blocked, turn(2)], 3), [
    { role: "user", text: "prompt 2" },
    { role: "assistant", text: "reply 2" },
  ]);
});

test("historyWindow: five turns with maxTurns 3 keeps the last three pairs in order", () => {
  const turns = [turn(1), turn(2), turn(3), turn(4), turn(5)];
  assert.deepEqual(historyWindow(turns, 3), [
    { role: "user", text: "prompt 3" },
    { role: "assistant", text: "reply 3" },
    { role: "user", text: "prompt 4" },
    { role: "assistant", text: "reply 4" },
    { role: "user", text: "prompt 5" },
    { role: "assistant", text: "reply 5" },
  ]);
});

test("historyWindow: blocked turn is filtered before the last-N window", () => {
  const turns = [
    turn(1),
    turn(2, { reply: null, classification: "blocked" }),
    turn(3),
    turn(4),
    turn(5),
  ];
  assert.deepEqual(historyWindow(turns, 3), [
    { role: "user", text: "prompt 3" },
    { role: "assistant", text: "reply 3" },
    { role: "user", text: "prompt 4" },
    { role: "assistant", text: "reply 4" },
    { role: "user", text: "prompt 5" },
    { role: "assistant", text: "reply 5" },
  ]);
});

test("historyWindow: maxTurns larger than turn count keeps all turns without padding", () => {
  assert.deepEqual(historyWindow([turn(1), turn(2)], 5), [
    { role: "user", text: "prompt 1" },
    { role: "assistant", text: "reply 1" },
    { role: "user", text: "prompt 2" },
    { role: "assistant", text: "reply 2" },
  ]);
});

test("historyWindow: maxTurns 0 gives no messages", () => {
  assert.deepEqual(historyWindow([turn(1), turn(2)], 0), []);
});

test("validateSessionId: lowercase UUID v4 is accepted", () => {
  assert.equal(validateSessionId("11111111-1111-4111-8111-111111111111"), true);
});

test("validateSessionId: uppercase hex is rejected", () => {
  assert.equal(
    validateSessionId("11111111-1111-4111-8111-11111111111A"),
    false,
  );
});

test("validateSessionId: version nibble other than 4 is rejected", () => {
  assert.equal(
    validateSessionId("11111111-1111-1111-8111-111111111111"),
    false,
  );
});

test("validateSessionId: variant nibble outside 8/9/a/b is rejected", () => {
  assert.equal(
    validateSessionId("11111111-1111-4111-c111-111111111111"),
    false,
  );
});

test("validateSessionId: short UUID is rejected", () => {
  assert.equal(validateSessionId("11111111-1111-4111-8111-1111111111"), false);
});

test("validateSessionId: plain word and empty string are rejected", () => {
  assert.equal(validateSessionId("event"), false);
  assert.equal(validateSessionId(""), false);
});

test("isBlocked: blocked is true, safe and masked are false", () => {
  assert.equal(isBlocked("blocked"), true);
  assert.equal(isBlocked("safe"), false);
  assert.equal(isBlocked("masked"), false);
});
