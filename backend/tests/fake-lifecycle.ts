import type { LifecyclePort } from "@/core/ports";

export function fakeLifecycle(): LifecyclePort {
  return {
    ensure: async (config) => ({
      guardrailId: config.guardrailId,
      createdGuardrail: false,
      createdBudget: false,
    }),
    destroy: async () => ({
      taggedGuardrails: [],
      deletedGuardrails: 0,
      deletedBudget: false,
    }),
  };
}
