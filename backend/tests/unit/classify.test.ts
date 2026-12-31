// Unit: classify blocked/masked/safe plus every trace-shape branch.
import { test } from "node:test";
import assert from "node:assert/strict";

import { classify } from "@/core/classify";

test("blocked: guardrail_intervened classifies as blocked", () => {
  assert.equal(classify({ stopReason: "guardrail_intervened" }), "blocked");
});

test("blocked: intervention wins even when a trace is present", () => {
  assert.equal(
    classify({
      stopReason: "guardrail_intervened",
      trace: { guardrail: { outputAssessments: { pin: [{}] } } },
    }),
    "blocked",
  );
});

test("blocked: intervention with plain text and no placeholders", () => {
  assert.equal(
    classify({ stopReason: "guardrail_intervened", text: "Sorry." }),
    "blocked",
  );
});

test("masked: intervention with placeholder-bearing text", () => {
  assert.equal(
    classify({
      stopReason: "guardrail_intervened",
      text: "Reach me at {EMAIL} or {PHONE}.",
    }),
    "masked",
  );
});

test("masked: intervention text with missing stopReason is safe, placeholders alone never mask", () => {
  assert.equal(classify({ text: "Reach me at {EMAIL}." }), "safe");
});

test("safe: end_turn stays safe whatever the trace shape", () => {
  assert.equal(
    classify({
      stopReason: "end_turn",
      trace: { guardrail: { outputAssessments: { pin: [{}] } } },
    }),
    "safe",
  );
});

test("safe: ordinary end_turn without trace is safe", () => {
  assert.equal(classify({ stopReason: "end_turn" }), "safe");
});

test("safe: null trace is safe", () => {
  assert.equal(classify({ stopReason: "end_turn", trace: null }), "safe");
});

test("safe: undefined trace is safe", () => {
  assert.equal(classify({ stopReason: "end_turn", trace: undefined }), "safe");
});

test("safe: trace without a guardrail key is safe", () => {
  assert.equal(classify({ stopReason: "end_turn", trace: {} }), "safe");
});

test("safe: trace with null guardrail value is safe", () => {
  assert.equal(
    classify({ stopReason: "end_turn", trace: { guardrail: null } }),
    "safe",
  );
});

test("safe: non-object trace is safe", () => {
  assert.equal(
    classify({
      stopReason: "end_turn",
      trace: "guardrail" as unknown as { guardrail?: unknown },
    }),
    "safe",
  );
});

test("safe: empty result is safe", () => {
  assert.equal(classify({}), "safe");
});
