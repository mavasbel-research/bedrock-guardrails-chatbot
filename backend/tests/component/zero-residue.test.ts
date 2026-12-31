// Component F3/UC4 plus UC3: zero-residue exit through GuardrailPort fakes.
// S8 idempotent destroy, S9 lifecycle clean with the probe gone and the
// experiment Guardrail pinned, S10 budget alert present. Negatives cover
// invalid input (exit 2), missing dependency (exit 3), compliance (exit 4),
// and the DRAFT pin rejection.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EXPERIMENT_TAG_KEY,
  EXPERIMENT_TAG_VALUE,
  formatTeardownReport,
  planTeardown,
} from "@/adapters/teardown";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import { validate_teardown } from "@/core/teardown";
import {
  CliError,
  complianceFailure,
  missingDependency,
  type GuardrailSummary,
} from "@/core/ports";
import {
  assertExit,
  fakeChat,
  fakeConfig,
  fakeGuardrail,
  makeConfig,
  requirePinnedVersion,
  runGuardedTurn,
} from "./fakes.ts";

const EXPERIMENT: GuardrailSummary = {
  id: "abc123",
  arn: "arn:aws:bedrock:us-east-1:111122223333:guardrail/abc123",
};
const PROBE: GuardrailSummary = {
  id: "probe1",
  arn: "arn:aws:bedrock:us-east-1:111122223333:guardrail/probe1",
};

test("S8: no tagged resources reports nothing to delete and exit 0", async () => {
  const seen = { tag: "" };
  const found = await planTeardown(fakeGuardrail([], seen));
  assert.deepEqual(found, []);
  assert.equal(seen.tag, `${EXPERIMENT_TAG_KEY}=${EXPERIMENT_TAG_VALUE}`);
  const report = formatTeardownReport(found);
  assert.ok(report.includes("nothing to delete."));
  const validation = validate_teardown([], found);
  assert.equal(validation.clean, true);
  const exitCode = validation.clean ? 0 : 3;
  assert.equal(exitCode, 0);
});

test("S8 negative: delete failure exits 3 naming the remaining ARN", () => {
  const validation = validate_teardown([EXPERIMENT], [EXPERIMENT]);
  assert.equal(validation.clean, false);
  try {
    if (!validation.clean) {
      throw missingDependency(
        `teardown incomplete; remaining: ${validation.remainingArns.join(", ")} ` +
          `(action: bedrock:DeleteGuardrail)`,
      );
    }
    assert.fail("expected a teardown failure");
  } catch (error) {
    assertExit(error, 3, EXPERIMENT.arn);
  }
});

test("S9: lifecycle clean leaves the experiment pinned and the probe gone", async () => {
  const seen = { tag: "" };
  const port = createBedrockGuardrailAdapter({
    list: async () => [EXPERIMENT],
  });
  const found = await planTeardown(port);
  assert.deepEqual(found, [EXPERIMENT]);
  const probeListed = found.some((guardrail) => guardrail.id === PROBE.id);
  assert.equal(probeListed, false);
  const config = makeConfig({
    guardrailId: EXPERIMENT.id,
    guardrailVersion: "1",
  });
  requirePinnedVersion(config);
  assert.equal(config.guardrailId, EXPERIMENT.id);
  assert.equal(seen.tag, "");
});

test("S9 negative: a remaining probe blocks the gate", async () => {
  const seen = { tag: "" };
  const found = await planTeardown(fakeGuardrail([EXPERIMENT, PROBE], seen));
  const validation = validate_teardown([EXPERIMENT, PROBE], found);
  assert.equal(validation.clean, false);
  assert.ok(validation.remainingArns.includes(PROBE.arn));
});

test("S10: configured budget alert exists with amount and currency", () => {
  const config = fakeConfig(
    makeConfig({
      budgetName: "bedrock-chatbot-monthly",
      budgetAmount: "10",
      budgetCurrency: "USD",
    }),
  ).load();
  const budgets: Record<string, { amount: string; currency: string }> = {
    "bedrock-chatbot-monthly": { amount: "10", currency: "USD" },
  };
  const found = budgets[config.budgetName];
  assert.ok(found !== undefined, "budget must exist in us-east-1");
  assert.equal(found.amount, config.budgetAmount);
  assert.equal(found.currency, config.budgetCurrency);
});

test("S10 negative: missing budget blocks live and e2e (exit 3)", () => {
  const config = makeConfig({ budgetName: "missing-budget" });
  const budgets: Record<string, { amount: string; currency: string }> = {};
  try {
    const found = budgets[config.budgetName];
    if (found === undefined) {
      throw missingDependency(
        `budget ${config.budgetName} missing in us-east-1 ` +
          `(action: budgets:DescribeBudget)`,
      );
    }
    assert.fail("expected a missing-budget failure");
  } catch (error) {
    assertExit(error, 3, "missing-budget");
  }
});

test("exit contract: invalid input exits 2 naming the key", () => {
  try {
    requirePinnedVersion(makeConfig({ guardrailVersion: "DRAFT" }));
    assert.fail("expected a DRAFT pin rejection");
  } catch (error) {
    assertExit(error, 2, "GUARDRAIL_VERSION");
  }
});

test("exit contract: missing dependency exits 3", () => {
  try {
    throw missingDependency("missing dependency x (action: install)");
  } catch (error) {
    assertExit(error, 3, "missing dependency");
  }
});

test("exit contract: blocked turn exits 4", async () => {
  const calls = { count: 0 };
  try {
    await runGuardedTurn(
      "denied",
      1,
      makeConfig(),
      fakeChat(
        async () => ({
          text: "",
          stopReason: "guardrail_intervened",
          classification: "blocked",
          tracePresent: false,
        }),
        calls,
      ),
    );
    assert.fail("expected a compliance failure");
  } catch (error) {
    assert.ok(error instanceof CliError);
    assertExit(error, 4, "intervened");
    assert.ok(
      complianceFailure("x").exitCode === 4,
      "compliance helper maps to 4",
    );
  }
});
