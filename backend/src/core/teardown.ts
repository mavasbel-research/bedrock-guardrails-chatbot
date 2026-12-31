export const EXPERIMENT_TAG_KEY = "project";
export const EXPERIMENT_TAG_VALUE = "bedrock-guardrails-chatbot";

export async function planTeardown(
  port: GuardrailPort,
): Promise<GuardrailSummary[]> {
  return port.listTagged(EXPERIMENT_TAG_KEY, EXPERIMENT_TAG_VALUE);
}

// Pure teardown validation: compares Guardrail inventories before and after
// deletion. Used by tests and the final clean-exit proof; the step 8 CLI only
// runs the check-mode list, never a delete.

import type { GuardrailPort, GuardrailSummary } from "@/core/ports";

export interface TeardownValidation {
  clean: boolean;
  remainingArns: string[];
  deletedCount: number;
}

export function validate_teardown(
  before: GuardrailSummary[],
  after: GuardrailSummary[],
): TeardownValidation {
  return {
    clean: after.length === 0,
    remainingArns: after.map((guardrail) => guardrail.arn),
    deletedCount: Math.max(0, before.length - after.length),
  };
}
