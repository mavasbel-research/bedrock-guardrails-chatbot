// Application use cases for resource check and teardown proof. The check
// path lists tagged guardrails only; teardown calls the optional lifecycle
// port and reports whether it deleted resources.

import type {
  GuardrailPort,
  GuardrailSummary,
  LifecyclePort,
  ResolvedConfig,
} from "@/core/ports";
import { planTeardown } from "@/core/teardown";

export interface TeardownReport {
  checkMode: boolean;
  taggedGuardrails: GuardrailSummary[];
  deleted: boolean;
  deletedGuardrails?: number;
  deletedBudget?: boolean;
  note?: string;
}

function summarize(found: GuardrailSummary[]): GuardrailSummary[] {
  return found.map((guardrail) => ({
    id: guardrail.id,
    arn: guardrail.arn,
  }));
}

export async function checkResources(
  guardrails: GuardrailPort,
): Promise<TeardownReport> {
  const found = await planTeardown(guardrails);
  return {
    checkMode: true,
    taggedGuardrails: summarize(found),
    deleted: false,
    note: "check mode: nothing was deleted.",
  };
}

export async function runTeardown(
  config: ResolvedConfig,
  guardrails: GuardrailPort,
  lifecycle?: LifecyclePort,
): Promise<TeardownReport> {
  if (lifecycle === undefined) {
    return checkResources(guardrails);
  }
  const destroyed = await lifecycle.destroy(config);
  return {
    checkMode: false,
    taggedGuardrails: summarize(destroyed.taggedGuardrails),
    deleted: true,
    deletedGuardrails: destroyed.deletedGuardrails,
    deletedBudget: destroyed.deletedBudget,
    note: `teardown complete: deleted ${destroyed.deletedGuardrails} guardrail(s) and budget ${destroyed.deletedBudget ? "yes" : "no"}.`,
  };
}
