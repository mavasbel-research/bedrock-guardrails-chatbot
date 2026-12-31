// Pure session rules: no I/O, no adapters. Every value is derived from its
// arguments so the HTTP adapter and tests share one source of truth.

import type {
  HistoryMessage,
  TurnClassification,
  TurnRecord,
} from "@/core/ports";

export const TITLE_MAX_LENGTH = 60;

/** Collapse whitespace, trim, and cut to 60 characters without an ellipsis. */
export function normalizeSessionTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH);
}

/** Derive the initial session title from its first prompt. */
export function titleFromPrompt(prompt: string): string {
  return normalizeSessionTitle(prompt);
}

/** The seq the next appended turn will receive (1-based). */
export function nextTurnNumber(turns: TurnRecord[]): number {
  return turns.length + 1;
}

/**
 * Prior turns as user/assistant message pairs, oldest first. Turns without a
 * reply (blocked) are skipped, then the last `maxTurns` pairs are returned.
 */
export function historyWindow(
  turns: TurnRecord[],
  maxTurns: number,
): HistoryMessage[] {
  if (maxTurns <= 0) {
    return [];
  }
  const answered = turns.filter((turn) => turn.reply !== null);
  const window = answered.slice(-maxTurns);
  const messages: HistoryMessage[] = [];
  for (const turn of window) {
    messages.push({ role: "user", text: turn.prompt });
    messages.push({ role: "assistant", text: turn.reply as string });
  }
  return messages;
}

/** Lowercase UUID version 4 form, e.g. 11111111-1111-4111-8111-111111111111. */
export function validateSessionId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    id,
  );
}

export function isBlocked(classification: TurnClassification): boolean {
  return classification === "blocked";
}
