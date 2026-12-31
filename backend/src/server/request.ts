// Request-body primitives shared by the route handlers.
//
// Hono's bodyLimit middleware enforces MAX_BODY_BYTES before a handler reads
// the body. parseJsonObject validates the decoded JSON object shape.

import { badInput } from "@/core/ports";

export const MAX_BODY_BYTES = 1_048_576;

export function parseJsonObject(
  text: string,
  key: "prompt" | "title" = "prompt",
): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text === "" ? "{}" : text);
  } catch {
    throw badInput(key, "request body must be a JSON object");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw badInput(key, "request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}
