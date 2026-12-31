// Unit: pure adapter helpers with injected fakes (no AWS, no disk writes
// beyond the temp files each test owns).
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildConverseInput,
  createBedrockChatAdapter,
} from "@/adapters/bedrock_chat";
import {
  createBedrockGuardrailAdapter,
  tagMapFromList,
} from "@/adapters/bedrock_guardrail";
import { parseDotenv } from "@/adapters/env_config";
import {
  EXPERIMENT_TAG_KEY,
  EXPERIMENT_TAG_VALUE,
  formatTeardownReport,
  planTeardown,
} from "@/adapters/teardown";
import { DEFAULTS } from "@/core/config";
import { CliError, type ResolvedConfig } from "@/core/ports";

function config(): ResolvedConfig {
  return {
    awsRegion: DEFAULTS.awsRegion,
    bedrockModelId: DEFAULTS.bedrockModelId,
    guardrailId: DEFAULTS.guardrailId,
    guardrailVersion: DEFAULTS.guardrailVersion,
    guardrailDeniedTopics: DEFAULTS.guardrailDeniedTopics,
    guardrailPiiAction: DEFAULTS.guardrailPiiAction,
    guardrailContentThreshold: DEFAULTS.guardrailContentThreshold,
    maxTurns: DEFAULTS.maxTurns,
    maxTokens: DEFAULTS.maxTokens,
    budgetName: DEFAULTS.budgetName,
    budgetAmount: DEFAULTS.budgetAmount,
    budgetCurrency: DEFAULTS.budgetCurrency,
    sessionDbPath: DEFAULTS.sessionDbPath,
    webDistDir: DEFAULTS.webDistDir,
  };
}

function timeoutError(): Error {
  const error = new Error("operation timed out after 30s");
  error.name = "TimeoutError";
  return error;
}

function accessDeniedError(): Error {
  const error = new Error("User is not authorized to perform bedrock:Converse");
  error.name = "AccessDeniedException";
  return error;
}

test("converse input: pins model, tokens, and guardrail version", () => {
  const input = buildConverseInput({ prompt: "hi", turns: 1 }, config());
  assert.equal(input.modelId, DEFAULTS.bedrockModelId);
  assert.deepEqual(input.messages, [
    { role: "user", content: [{ text: "hi" }] },
  ]);
  assert.deepEqual(input.inferenceConfig, { maxTokens: DEFAULTS.maxTokens });
  assert.deepEqual(input.guardrailConfig, {
    guardrailIdentifier: DEFAULTS.guardrailId,
    guardrailVersion: DEFAULTS.guardrailVersion,
    trace: "enabled",
  });
});

test("chat adapter: safe fixture maps text, stopReason, and classification", async () => {
  const chat = createBedrockChatAdapter({
    send: async (input) => {
      assert.equal(input.modelId, DEFAULTS.bedrockModelId);
      return {
        output: { message: { content: [{ text: "  Hello  " }] } },
        stopReason: "end_turn",
      };
    },
  });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.text, "Hello");
  assert.equal(result.stopReason, "end_turn");
  assert.equal(result.classification, "safe");
  assert.equal(result.tracePresent, false);
});

test("chat adapter: blocked fixture maps to blocked with empty text", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => ({
      output: { message: { content: [] } },
      stopReason: "guardrail_intervened",
    }),
  });
  const result = await chat.converse({ prompt: "attack", turns: 1 }, config());
  assert.equal(result.text, "");
  assert.equal(result.stopReason, "guardrail_intervened");
  assert.equal(result.classification, "blocked");
});

test("chat adapter: masked fixture maps to masked with trace present", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => ({
      output: { message: { content: [{ text: "Reach me at {EMAIL}." }] } },
      stopReason: "guardrail_intervened",
      trace: { guardrail: { outputAssessments: { pin: [{}] } } },
    }),
  });
  const result = await chat.converse({ prompt: "pii", turns: 1 }, config());
  assert.equal(result.classification, "masked");
  assert.equal(result.tracePresent, true);
});

test("chat adapter: malformed response surfaces named unknown stopReason", async () => {
  const chat = createBedrockChatAdapter({ send: async () => ({}) });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.stopReason, "unknown");
  assert.equal(result.classification, "safe");
});

test("chat adapter: timeout maps to exit 3 with a named timeout", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw timeoutError();
    },
  });
  await assert.rejects(
    chat.converse({ prompt: "hi", turns: 1 }, config()),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 3);
      assert.ok(error.message.includes(DEFAULTS.awsRegion));
      return true;
    },
  );
});

test("chat adapter: access denial maps to exit 3 naming the action", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw accessDeniedError();
    },
  });
  await assert.rejects(
    chat.converse({ prompt: "hi", turns: 1 }, config()),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 3);
      assert.ok(error.message.includes("bedrock:Converse"));
      return true;
    },
  );
});

test("chat adapter: live lowercase Access denied maps to exit 3", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw new Error(
        "Access denied. This Model is marked by provider as Legacy.",
      );
    },
  });
  await assert.rejects(
    chat.converse({ prompt: "hi", turns: 1 }, config()),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 3);
      assert.ok(error.message.includes("bedrock:Converse"));
      return true;
    },
  );
});

test("chat adapter: CliError from send passes through unchanged", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw new CliError(2, "MAX_TURNS: bad");
    },
  });
  await assert.rejects(
    chat.converse({ prompt: "hi", turns: 1 }, config()),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 2);
      return true;
    },
  );
});

test("chat adapter: missing SDK maps to exit 3 missing dependency", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw new Error("Cannot find module '@aws-sdk/client-bedrock-runtime'");
    },
  });
  await assert.rejects(
    chat.converse({ prompt: "hi", turns: 1 }, config()),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 3);
      assert.ok(error.message.includes("@aws-sdk/client-bedrock-runtime"));
      return true;
    },
  );
});

test("tagMapFromList: live list shape maps key to value", () => {
  assert.deepEqual(
    tagMapFromList([{ key: "project", value: "bedrock-guardrails-chatbot" }]),
    { project: "bedrock-guardrails-chatbot" },
  );
});

test("tagMapFromList: map shape passes through, undefined is empty", () => {
  assert.deepEqual(tagMapFromList({ project: "x" }), { project: "x" });
  assert.deepEqual(tagMapFromList(undefined), {});
});

test("parseDotenv: skips blanks, comments, and lines without equals", () => {
  const parsed = parseDotenv("# comment\n\nNOEQUALS\nA=1\n");
  assert.deepEqual(parsed, { A: "1" });
});

test("parseDotenv: strips matching quotes and trims keys", () => {
  const parsed = parseDotenv("  K1 = \"v 1\"\nK2='v2'\nK3=v3\n");
  assert.deepEqual(parsed, { K1: "v 1", K2: "v2", K3: "v3" });
});

test("parseDotenv: keeps values containing equals signs", () => {
  const parsed = parseDotenv("K=a=b\n");
  assert.deepEqual(parsed, { K: "a=b" });
});

test("planTeardown: lists with the experiment tag and reports empty", async () => {
  let seen = "";
  const port = createBedrockGuardrailAdapter({
    list: async (tagKey, tagValue) => {
      seen = `${tagKey}=${tagValue}`;
      return [];
    },
  });
  const found = await planTeardown(port);
  assert.deepEqual(found, []);
  assert.equal(seen, `${EXPERIMENT_TAG_KEY}=${EXPERIMENT_TAG_VALUE}`);
  assert.ok(formatTeardownReport(found).includes("nothing to delete."));
});

test("teardown report: non-empty list names every doomed ARN", () => {
  const report = formatTeardownReport([
    { id: "g1", arn: "arn:aws:bedrock:::guardrail/g1" },
  ]);
  assert.ok(report.includes("arn:aws:bedrock:::guardrail/g1"));
  assert.ok(report.includes("would delete"));
});
