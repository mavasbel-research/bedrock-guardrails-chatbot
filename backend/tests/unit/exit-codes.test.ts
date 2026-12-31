// Unit: exit-code mapping plus teardown validation branches.
// Authoritative codes (plan step 8): 0 success, 2 bad input naming the key,
// 3 missing dependency or AWS denial with the ARN or action,
// 4 compliance failure.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  badInput,
  CliError,
  complianceFailure,
  missingDependency,
  type GuardrailSummary,
} from "@/core/ports";
import { validate_teardown } from "@/core/teardown";

test("exit codes: badInput maps to 2 and names the key", () => {
  const error = badInput("MAX_TURNS", "must be a positive integer");
  assert.ok(error instanceof CliError);
  assert.ok(error instanceof Error);
  assert.equal(error.exitCode, 2);
  assert.equal(error.key, "MAX_TURNS");
  assert.ok(error.message.includes("MAX_TURNS"));
});

test("exit codes: missingDependency maps to 3", () => {
  const error = missingDependency("missing dependency x (action: install)");
  assert.equal(error.exitCode, 3);
  assert.equal(error.key, undefined);
});

test("exit codes: complianceFailure maps to 4", () => {
  const error = complianceFailure("guardrail g version 1 intervened");
  assert.equal(error.exitCode, 4);
});

test("exit codes: CliError carries name and message", () => {
  const error = new CliError(2, "AWS_REGION: bad");
  assert.equal(error.name, "CliError");
  assert.equal(error.message, "AWS_REGION: bad");
});

test("teardown: empty before and after is clean with nothing remaining", () => {
  const result = validate_teardown([], []);
  assert.equal(result.clean, true);
  assert.deepEqual(result.remainingArns, []);
  assert.equal(result.deletedCount, 0);
});

test("teardown: partial delete is not clean and names the remaining ARN", () => {
  const before: GuardrailSummary[] = [
    { id: "a", arn: "arn:aws:bedrock:::guardrail/a" },
    { id: "b", arn: "arn:aws:bedrock:::guardrail/b" },
  ];
  const after: GuardrailSummary[] = [
    { id: "b", arn: "arn:aws:bedrock:::guardrail/b" },
  ];
  const result = validate_teardown(before, after);
  assert.equal(result.clean, false);
  assert.deepEqual(result.remainingArns, ["arn:aws:bedrock:::guardrail/b"]);
  assert.equal(result.deletedCount, 1);
});

test("teardown: full delete is clean and counts every deletion", () => {
  const before: GuardrailSummary[] = [
    { id: "a", arn: "arn:aws:bedrock:::guardrail/a" },
  ];
  const result = validate_teardown(before, []);
  assert.equal(result.clean, true);
  assert.equal(result.deletedCount, 1);
});

test("teardown: growth never reports a negative deletion count", () => {
  const result = validate_teardown(
    [],
    [{ id: "a", arn: "arn:aws:bedrock:::guardrail/a" }],
  );
  assert.equal(result.clean, false);
  assert.equal(result.deletedCount, 0);
});
