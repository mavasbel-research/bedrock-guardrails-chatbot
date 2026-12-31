// Pure spend and turn caps. Token counts are estimates
// (ceil(chars / 4), minimum 1); the real model call enforces maxTokens.

import { badInput, type ResolvedConfig } from "@/core/ports";

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function checkCaps(
  prompt: string,
  turns: number,
  config: ResolvedConfig,
): void {
  if (!Number.isInteger(turns) || turns < 1) {
    throw badInput(
      "MAX_TURNS",
      `turns must be a positive integer, got ${JSON.stringify(String(turns))}`,
    );
  }
  if (turns > config.maxTurns) {
    throw badInput(
      "MAX_TURNS",
      `requested ${turns} turn(s) exceeds cap of ${config.maxTurns}`,
    );
  }
  const estimated = estimateTokens(prompt);
  if (estimated > config.maxTokens) {
    throw badInput(
      "MAX_TOKENS",
      `prompt estimates ~${estimated} tokens, exceeds cap of ${config.maxTokens}`,
    );
  }
}
