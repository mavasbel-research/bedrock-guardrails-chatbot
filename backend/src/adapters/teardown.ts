// Teardown check mode (step 8): list tagged experiment Guardrails and report.
// The tag constants and pure plan live in core/teardown; this adapter module
// keeps the CLI report formatter and re-exports the shared helpers.

import type { GuardrailSummary } from "@/core/ports";
import {
  EXPERIMENT_TAG_KEY,
  EXPERIMENT_TAG_VALUE,
  planTeardown,
} from "@/core/teardown";

export { EXPERIMENT_TAG_KEY, EXPERIMENT_TAG_VALUE, planTeardown };

export function formatTeardownReport(found: GuardrailSummary[]): string {
  const lines: string[] = [
    "check mode: nothing was deleted (deletion runs in the step 14 destroy).",
    `tagged guardrails (${EXPERIMENT_TAG_KEY}=${EXPERIMENT_TAG_VALUE}): ${found.length}`,
  ];
  for (const guardrail of found) {
    lines.push(`would delete: ${guardrail.arn} (id ${guardrail.id})`);
  }
  if (found.length === 0) {
    lines.push("nothing to delete.");
  }
  return lines.join("\n");
}
