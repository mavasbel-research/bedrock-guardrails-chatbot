// Application use cases for persisted sessions: create the first turn,
// append a bounded-history turn, and rename the title. Ports are injected;
// no HTTP, filesystem or SDK access here.

import { checkCaps } from "@/core/caps";
import { badInput } from "@/core/ports";
import {
  type ChatPort,
  type ResolvedConfig,
  type SessionPort,
  type SessionRecord,
} from "@/core/ports";
import {
  historyWindow,
  isBlocked,
  nextTurnNumber,
  normalizeSessionTitle,
  titleFromPrompt,
} from "@/core/session";

export interface SessionPorts {
  chat: ChatPort;
  sessions: SessionPort;
}

export async function createSessionWithFirstTurn(
  config: ResolvedConfig,
  ports: SessionPorts,
  prompt: string,
): Promise<SessionRecord> {
  checkCaps(prompt, 1, config);
  const result = await ports.chat.converse({ prompt, turns: 1 }, config);
  const reply = isBlocked(result.classification) ? null : result.text;
  return ports.sessions.create({
    title: titleFromPrompt(prompt),
    firstTurn: {
      prompt,
      reply,
      classification: result.classification,
      stopReason: result.stopReason,
    },
  });
}

export async function appendSessionTurn(
  config: ResolvedConfig,
  ports: SessionPorts,
  id: string,
  prompt: string,
): Promise<SessionRecord | null> {
  const existing = await ports.sessions.get(id);
  if (existing === null) {
    return null;
  }
  const next = nextTurnNumber(existing.turns);
  checkCaps(prompt, next, config);
  const history = historyWindow(existing.turns, config.maxTurns);
  const result = await ports.chat.converse(
    { prompt, turns: next, history },
    config,
  );
  const reply = isBlocked(result.classification) ? null : result.text;
  return ports.sessions.appendTurn(id, {
    prompt,
    reply,
    classification: result.classification,
    stopReason: result.stopReason,
  });
}

export async function renameSessionTitle(
  sessions: SessionPort,
  id: string,
  rawTitle: string,
): Promise<SessionRecord | null> {
  const title = normalizeSessionTitle(rawTitle);
  if (title.length === 0) {
    throw badInput(
      "title",
      "title must be a non-empty string and the only field",
    );
  }
  return sessions.rename(id, title);
}
