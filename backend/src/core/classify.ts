// Pure guardrail result classification. Input is the in-memory Converse
// response shape only; this module never writes trace values anywhere.
//
// Measured Converse behavior (us-east-1, 2026-12-13, guardrail 8whkm64jpiec v1):
// denied topic input -> stopReason guardrail_intervened, no usable text.
// generated PII output -> stopReason guardrail_intervened, text carries
//   placeholders such as {EMAIL} and {PHONE}, no raw PII.
// benign or input-anonymized calls -> end_turn; trace key trees are
//   identical whether or not input anonymization ran, so trace presence
//   alone never signals masking. Masked therefore means intervention plus
//   placeholder-bearing text, exactly as scenario S4 states it.

import type { Classification } from "@/core/ports";

const PLACEHOLDER = /\{[A-Z][A-Z_]*\}/;

export interface ConverseResultLike {
  stopReason?: string;
  text?: string;
  trace?: { guardrail?: { outputAssessments?: unknown } | null } | null;
}

export function classify(result: ConverseResultLike): Classification {
  if (result.stopReason === "guardrail_intervened") {
    if (result.text !== undefined && PLACEHOLDER.test(result.text)) {
      return "masked";
    }
    return "blocked";
  }
  return "safe";
}
