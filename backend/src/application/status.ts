// Application use case for GET /api/status: reports non-secret configuration
// and whether the configured guardrail id and version are live.

import type { GuardrailPort, ResolvedConfig } from "@/core/ports";
import { planTeardown } from "@/core/teardown";

export interface StatusReport {
  credentialsPresent: boolean;
  guardrailLive: boolean;
  model: string;
  guardrailId: string;
  guardrailVersion: string;
  region: string;
}

export const DEFAULT_PROBE_TIMEOUT_MS = 8000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`status probe timed out after ${ms} ms`));
    }, ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

async function probeGuardrailLive(
  guardrails: GuardrailPort,
  config: ResolvedConfig,
): Promise<boolean> {
  const found = await planTeardown(guardrails);
  if (!found.some((guardrail) => guardrail.id === config.guardrailId)) {
    return false;
  }
  return guardrails.isVersionReady(config.guardrailId, config.guardrailVersion);
}

export async function buildStatusReport(deps: {
  config: ResolvedConfig;
  guardrails: GuardrailPort;
  credentialsPresent: boolean;
  probeTimeoutMs?: number;
}): Promise<StatusReport> {
  let guardrailLive = false;
  try {
    guardrailLive = await withTimeout(
      probeGuardrailLive(deps.guardrails, deps.config),
      deps.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS,
    );
  } catch {
    guardrailLive = false;
  }
  return {
    credentialsPresent: deps.credentialsPresent,
    guardrailLive,
    model: deps.config.bedrockModelId,
    guardrailId: deps.config.guardrailId,
    guardrailVersion: deps.config.guardrailVersion,
    region: deps.config.awsRegion,
  };
}
