// Live S9 (UC3): the guardrail port defaults to us-east-1 when no region
// override is given. Control-plane only; zero Converse calls.
import { test } from "node:test";
import assert from "node:assert/strict";

import { EXPERIMENT_TAG_KEY, EXPERIMENT_TAG_VALUE } from "@/adapters/teardown";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import { EnvConfigAdapter } from "@/adapters/env_config";

test("S9 live: bare adapter defaults to us-east-1 and lists the guardrail", async () => {
  const port = createBedrockGuardrailAdapter();
  const found = await port.listTagged(EXPERIMENT_TAG_KEY, EXPERIMENT_TAG_VALUE);
  const ids = found.map((guardrail) => guardrail.id);
  assert.ok(ids.includes(new EnvConfigAdapter().load().guardrailId));
});
