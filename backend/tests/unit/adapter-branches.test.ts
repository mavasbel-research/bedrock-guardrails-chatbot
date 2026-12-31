// Unit: adapter denial-chain, trace/output-shape, and tag-map branches plus
// the composition-root re-export surface. Every branch has a killing test;
// no AWS, no disk writes.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  createBedrockChatAdapter,
  type ConverseResponseLike,
} from "@/adapters/bedrock_chat";
import {
  createBedrockGuardrailAdapter,
  tagMapFromList,
  type GuardrailControlDeps,
} from "@/adapters/bedrock_guardrail";
import { DEFAULTS } from "@/core/config";
import { CliError, type ResolvedConfig } from "@/core/ports";
import * as root from "@/index";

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

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

test("index: composition root re-exports every port and adapter", () => {
  assert.equal(typeof root.load_config, "function");
  assert.equal(typeof root.classify, "function");
  assert.equal(typeof root.checkCaps, "function");
  assert.equal(typeof root.validate_teardown, "function");
  assert.equal(typeof root.EnvConfigAdapter, "function");
  assert.equal(typeof root.createBedrockChatAdapter, "function");
  assert.equal(typeof root.createBedrockGuardrailAdapter, "function");
  assert.equal(typeof root.planTeardown, "function");
  assert.equal(typeof root.formatTeardownReport, "function");
});

test("chat adapter: unauthorized error maps to exit 3 naming the action", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw namedError("Error", "Unauthorized: bad token");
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

test("chat adapter: forbidden error maps to exit 3 naming the action", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw namedError("Error", "Forbidden for this principal");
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

test("chat adapter: not-authorized error maps to exit 3 naming the action", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw namedError("Error", "user is not authorized to call converse");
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

test("chat adapter: module-not-found by name maps to exit 3 missing dependency", async () => {
  class ModuleNotFoundError extends Error {}
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw new ModuleNotFoundError("nothing here");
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

test("chat adapter: non-error throw maps to exit 3 with the region", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => {
      throw "boom";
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

test("chat adapter: null trace is not present", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => ({ stopReason: "end_turn", trace: null }),
  });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.tracePresent, false);
});

test("chat adapter: non-object trace is not present", async () => {
  const chat = createBedrockChatAdapter({
    send: async () =>
      ({
        stopReason: "end_turn",
        trace: "x",
      }) as unknown as ConverseResponseLike,
  });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.tracePresent, false);
});

test("chat adapter: trace without a guardrail key is not present", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => ({ stopReason: "end_turn", trace: {} }),
  });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.tracePresent, false);
});

test("chat adapter: trace with a null guardrail value is not present", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => ({ stopReason: "end_turn", trace: { guardrail: null } }),
  });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.tracePresent, false);
});

test("chat adapter: output without a message trims to empty text", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => ({ output: {}, stopReason: "end_turn" }),
  });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.text, "");
});

test("chat adapter: message without content trims to empty text", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => ({ output: { message: {} }, stopReason: "end_turn" }),
  });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.text, "");
});

test("chat adapter: block without text defaults to empty", async () => {
  const chat = createBedrockChatAdapter({
    send: async () => ({
      output: { message: { content: [{}] } },
      stopReason: "end_turn",
    }),
  });
  const result = await chat.converse({ prompt: "hi", turns: 1 }, config());
  assert.equal(result.text, "");
});

test("tagMapFromList: tag without a value maps to empty string", () => {
  assert.deepEqual(tagMapFromList([{ key: "project" }]), { project: "" });
});

test("tagMapFromList: tag without a key is dropped", () => {
  assert.deepEqual(tagMapFromList([{ value: "x" }]), {});
});

function fakeControl(
  pages: Array<{
    guardrails?: Array<{ id?: string; arn?: string }>;
    nextToken?: string;
  }>,
  tags: Record<string, Array<{ key?: string; value?: string }>>,
): GuardrailControlDeps & { calls: { lists: number; tags: number } } {
  const calls = { lists: 0, tags: 0 };
  let page = 0;
  return {
    calls,
    async sendList() {
      calls.lists += 1;
      return pages[page++] ?? {};
    },
    async sendTags(resourceARN: string) {
      calls.tags += 1;
      return { tags: tags[resourceARN] ?? [] };
    },
  };
}

test("guardrail adapter: skips entries missing id or arn, keeps the tagged one", async () => {
  const control = fakeControl(
    [
      {
        guardrails: [
          { arn: "arn:no-id" },
          { id: "no-arn" },
          { id: "g1", arn: "arn:g1" },
          { id: "g2", arn: "arn:g2" },
        ],
      },
    ],
    {
      "arn:g1": [{ key: "project", value: "bedrock-guardrails-chatbot" }],
      "arn:g2": [{ key: "project", value: "other" }],
    },
  );
  const port = createBedrockGuardrailAdapter({ control });
  const found = await port.listTagged("project", "bedrock-guardrails-chatbot");
  assert.deepEqual(found, [{ id: "g1", arn: "arn:g1" }]);
  assert.equal(control.calls.tags, 2);
});

test("guardrail adapter: follows nextToken across pages", async () => {
  const control = fakeControl(
    [
      { guardrails: [{ id: "g1", arn: "arn:g1" }], nextToken: "t" },
      { guardrails: [{ id: "g2", arn: "arn:g2" }] },
    ],
    {
      "arn:g1": [{ key: "project", value: "bedrock-guardrails-chatbot" }],
      "arn:g2": [{ key: "project", value: "bedrock-guardrails-chatbot" }],
    },
  );
  const port = createBedrockGuardrailAdapter({ control });
  const found = await port.listTagged("project", "bedrock-guardrails-chatbot");
  assert.deepEqual(found, [
    { id: "g1", arn: "arn:g1" },
    { id: "g2", arn: "arn:g2" },
  ]);
  assert.equal(control.calls.lists, 2);
});

test("guardrail adapter: page without guardrails ends the walk", async () => {
  const control = fakeControl([{}], {});
  const port = createBedrockGuardrailAdapter({ control });
  assert.deepEqual(
    await port.listTagged("project", "bedrock-guardrails-chatbot"),
    [],
  );
  assert.equal(control.calls.lists, 1);
});

test("guardrail adapter: CliError from control passes through", async () => {
  const port = createBedrockGuardrailAdapter({
    control: {
      async sendList() {
        throw new CliError(3, "denied");
      },
      async sendTags() {
        throw new Error("must not be called");
      },
    },
  });
  await assert.rejects(
    port.listTagged("project", "bedrock-guardrails-chatbot"),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 3);
      assert.equal(error.message, "denied");
      return true;
    },
  );
});

test("guardrail adapter: non-error control failure maps to exit 3", async () => {
  const port = createBedrockGuardrailAdapter({
    control: {
      async sendList() {
        throw "plain-string-denial";
      },
      async sendTags() {
        throw new Error("must not be called");
      },
    },
  });
  await assert.rejects(
    port.listTagged("project", "bedrock-guardrails-chatbot"),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 3);
      assert.ok(error.message.includes("plain-string-denial"));
      assert.ok(error.message.includes("bedrock:ListGuardrails"));
      return true;
    },
  );
});

test("guardrail adapter: control failure maps to exit 3 naming the action", async () => {
  const port = createBedrockGuardrailAdapter({
    control: {
      async sendList() {
        throw new Error("Access denied");
      },
      async sendTags() {
        throw new Error("must not be called");
      },
    },
  });
  await assert.rejects(
    port.listTagged("project", "bedrock-guardrails-chatbot"),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 3);
      assert.ok(error.message.includes("bedrock:ListGuardrails"));
      return true;
    },
  );
});

test("guardrail adapter: isVersionReady uses the override first", async () => {
  let calls = 0;
  const port = createBedrockGuardrailAdapter({
    versionReady: async (id, version) => {
      calls += 1;
      return id === "g-1" && version === "2";
    },
  });
  assert.equal(await port.isVersionReady("g-1", "2"), true);
  assert.equal(await port.isVersionReady("g-1", "1"), false);
  assert.equal(calls, 2);
});

test("guardrail adapter: isVersionReady checks GetGuardrail status READY", async () => {
  const control = (
    sendGet?: (input: Record<string, unknown>) => Promise<{ status?: string }>,
  ) => ({
    async sendList() {
      return { guardrailSummaries: [] };
    },
    async sendTags() {
      return { tags: [] };
    },
    ...(sendGet === undefined ? {} : { sendGet }),
  });
  const seen: Record<string, unknown>[] = [];
  const ready = createBedrockGuardrailAdapter({
    control: control(async (input) => {
      seen.push(input);
      return { status: "READY" };
    }),
  });
  assert.equal(await ready.isVersionReady("g-1", "2"), true);
  assert.deepEqual(seen, [
    { guardrailIdentifier: "g-1", guardrailVersion: "2" },
  ]);

  const draft = createBedrockGuardrailAdapter({
    control: control(async () => ({ status: "DRAFT" })),
  });
  assert.equal(await draft.isVersionReady("g-1", "2"), false);

  const missing = createBedrockGuardrailAdapter({ control: control() });
  assert.equal(await missing.isVersionReady("g-1", "2"), false);

  const failing = createBedrockGuardrailAdapter({
    control: control(async () => {
      throw new Error("ResourceNotFound");
    }),
  });
  assert.equal(await failing.isVersionReady("g-1", "2"), false);
});
