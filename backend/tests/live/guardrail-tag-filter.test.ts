// Live S9 (UC3): control-plane proof that the tag filter finds the pinned
// experiment guardrail. No Converse calls in this file. Boolean assertions
// only: the pinned id is listed, every ARN names its id.
import { test } from "node:test";
import assert from "node:assert/strict";

import { EXPERIMENT_TAG_KEY, EXPERIMENT_TAG_VALUE } from "@/adapters/teardown";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import { EnvConfigAdapter } from "@/adapters/env_config";

test("S9 live: tag filter lists the pinned experiment guardrail (UC3)", async () => {
  const port = createBedrockGuardrailAdapter({ region: "us-east-1" });
  const found = await port.listTagged(EXPERIMENT_TAG_KEY, EXPERIMENT_TAG_VALUE);
  const ids = found.map((guardrail) => guardrail.id);
  assert.ok(
    ids.includes(new EnvConfigAdapter().load().guardrailId),
    "experiment guardrail os42sinwrttn is listed",
  );
  for (const guardrail of found) {
    assert.ok(guardrail.arn.includes(guardrail.id));
  }
});
