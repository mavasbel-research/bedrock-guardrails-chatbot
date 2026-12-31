// Application use case for one stateless guarded chat turn. Validation and
// caps policy run before any Converse call; HTTP and CLI adapters share it.

import { checkCaps } from "@/core/caps";
import {
  badInput,
  type ChatPort,
  type ChatRequest,
  type ChatResult,
  type ResolvedConfig,
} from "@/core/ports";

export function buildStatelessChatRequest(
  config: ResolvedConfig,
  body: Record<string, unknown>,
): { request: ChatRequest; config: ResolvedConfig } {
  const prompt = body["prompt"];
  if (typeof prompt !== "string" || prompt.length < 1) {
    throw badInput("prompt", "prompt must be a non-empty string");
  }
  const capsRaw = body["caps"];
  let caps: Record<string, unknown> = {};
  if (capsRaw !== undefined) {
    if (
      typeof capsRaw !== "object" ||
      capsRaw === null ||
      Array.isArray(capsRaw)
    ) {
      throw badInput("prompt", "caps must be an object");
    }
    caps = capsRaw as Record<string, unknown>;
  }
  const turnsRaw = caps["turns"] ?? 1;
  if (typeof turnsRaw !== "number") {
    throw badInput(
      "MAX_TURNS",
      `turns must be a positive integer, got ${JSON.stringify(String(turnsRaw))}`,
    );
  }
  const maxTokensRaw = caps["maxTokens"] ?? config.maxTokens;
  if (typeof maxTokensRaw !== "number") {
    throw badInput(
      "MAX_TOKENS",
      `maxTokens must be a positive integer, got ${JSON.stringify(String(maxTokensRaw))}`,
    );
  }
  if (!Number.isInteger(maxTokensRaw) || maxTokensRaw < 1) {
    throw badInput(
      "MAX_TOKENS",
      `maxTokens must be a positive integer, got ${JSON.stringify(String(maxTokensRaw))}`,
    );
  }
  if (maxTokensRaw > config.maxTokens) {
    throw badInput(
      "MAX_TOKENS",
      `requested ${maxTokensRaw} exceeds server cap of ${config.maxTokens}`,
    );
  }
  if (!/^[0-9]+$/.test(config.guardrailVersion)) {
    throw badInput(
      "GUARDRAIL_VERSION",
      `chat needs a pinned numeric version, got ${JSON.stringify(config.guardrailVersion)}`,
    );
  }
  const effective = { ...config, maxTokens: maxTokensRaw };
  checkCaps(prompt, turnsRaw, effective);
  return { request: { prompt, turns: turnsRaw }, config: effective };
}

export async function converseGuarded(
  chat: ChatPort,
  config: ResolvedConfig,
  request: ChatRequest,
): Promise<ChatResult> {
  return chat.converse(request, config);
}
