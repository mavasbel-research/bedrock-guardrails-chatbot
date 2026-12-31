import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "@/core/config";
import {
  createLifecycleAdapter,
  type LifecycleDeps,
} from "@/adapters/lifecycle";
import type { ResolvedConfig } from "@/core/ports";

const config: ResolvedConfig = { ...DEFAULTS, guardrailId: "g1" };

function deps(overrides: Partial<LifecycleDeps> = {}): LifecycleDeps {
  return {
    listTagged: async () => [{ id: "g1", arn: "arn:g1" }],
    createGuardrail: async () => "g-new",
    deleteGuardrail: async () => {},
    budgetExists: async () => true,
    createBudget: async () => {},
    deleteBudget: async () => {},
    ...overrides,
  };
}

test("lifecycle ensure keeps existing guardrail and budget", async () => {
  const result = await createLifecycleAdapter(deps()).ensure(config);
  assert.deepEqual(result, {
    guardrailId: "g1",
    createdGuardrail: false,
    createdBudget: false,
  });
});

test("lifecycle ensure creates missing guardrail and budget", async () => {
  const result = await createLifecycleAdapter(
    deps({ listTagged: async () => [], budgetExists: async () => false }),
  ).ensure(config);
  assert.deepEqual(result, {
    guardrailId: "g-new",
    createdGuardrail: true,
    createdBudget: true,
  });
});

test("lifecycle destroy deletes tagged guardrails and budget, and tolerates absent budget", async () => {
  const deleted: string[] = [];
  const one = await createLifecycleAdapter(
    deps({
      deleteGuardrail: async (id) => {
        deleted.push(id);
      },
    }),
  ).destroy(config);
  assert.equal(one.deletedGuardrails, 1);
  assert.equal(one.deletedBudget, true);
  assert.deepEqual(deleted, ["g1"]);
  const two = await createLifecycleAdapter(
    deps({ listTagged: async () => [], budgetExists: async () => false }),
  ).destroy(config);
  assert.equal(two.deletedGuardrails, 0);
  assert.equal(two.deletedBudget, false);
});
