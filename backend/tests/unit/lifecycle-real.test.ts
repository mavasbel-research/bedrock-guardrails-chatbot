// Unit: realLifecycleDeps with injected SDK clients (no AWS calls). Covers
// guardrail policy assembly, create/delete commands, and budget presence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  realLifecycleDeps,
  type BedrockSdk,
  type BudgetsSdk,
} from "@/adapters/lifecycle";
import type { ResolvedConfig } from "@/core/ports";

function config(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return {
    awsRegion: "us-east-1",
    bedrockModelId: "amazon.nova-micro-v1:0",
    guardrailId: "g-1",
    guardrailVersion: "1",
    guardrailDeniedTopics: "",
    guardrailPiiAction: "mask",
    guardrailContentThreshold: "",
    maxTurns: 1,
    maxTokens: 64,
    budgetName: "bedrock-chatbot-monthly",
    budgetAmount: "10",
    budgetCurrency: "USD",
    sessionDbPath: ":memory:",
    webDistDir: "../frontend/dist",
    ...overrides,
  };
}

test("realLifecycleDeps: createGuardrail sends policies and creates version 1", async () => {
  const sent: Record<string, unknown>[] = [];
  const bedrock: BedrockSdk = {
    BedrockClient: class {
      send(command: unknown): Promise<Record<string, unknown>> {
        const index = sent.length + 1;
        sent.push(command as Record<string, unknown>);
        return Promise.resolve(index === 4 ? {} : { guardrailId: "new-id" });
      }
    },
    CreateGuardrailCommand: class {
      constructor(input: Record<string, unknown>) {
        Object.assign(this, input);
      }
    },
    CreateGuardrailVersionCommand: class {
      constructor(input: Record<string, unknown>) {
        Object.assign(this, input);
      }
    },
    DeleteGuardrailCommand: class {
      constructor(input: Record<string, unknown>) {
        Object.assign(this, input);
      }
    },
  };
  const budgets: BudgetsSdk = {
    BudgetsClient: class {
      send(): Promise<Record<string, unknown>> {
        return Promise.resolve({});
      }
    },
    DescribeBudgetCommand: class {},
    CreateBudgetCommand: class {},
    DeleteBudgetCommand: class {},
  };
  const deps = realLifecycleDeps("us-east-1", {
    bedrock,
    budgets,
    accountId: () => "111122223333",
  });
  assert.equal(
    await deps.createGuardrail(
      config({ guardrailDeniedTopics: "CustomTopic" }),
    ),
    "new-id",
  );
  assert.equal(sent.length, 2);
  const policy = sent[0]?.["topicPolicyConfig"] as {
    topicsConfig: Array<Record<string, unknown>>;
  };
  assert.equal((policy.topicsConfig[0] ?? {})["name"], "CustomTopic");
  assert.equal(sent[1]?.["guardrailIdentifier"], "new-id");
  sent.length = 0;
  await deps.createGuardrail(
    config({ guardrailDeniedTopics: "", guardrailPiiAction: "block" }),
  );
  const defaultPolicy = sent[0]?.["topicPolicyConfig"] as {
    topicsConfig: Array<Record<string, unknown>>;
  };
  assert.equal(
    (defaultPolicy.topicsConfig[0] ?? {})["name"],
    "InvestmentAdvice",
  );
  assert.equal(sent[0]?.["sensitiveInformationPolicyConfig"], undefined);
  await deps.deleteGuardrail("g-9");
  assert.equal(sent[2]?.["guardrailIdentifier"], "g-9");
  assert.equal(await deps.createGuardrail(config()), "");
});

test("realLifecycleDeps: budget exists, create and delete use account id", async () => {
  const sent: Record<string, unknown>[] = [];
  let exists = true;
  const bedrock: BedrockSdk = {
    BedrockClient: class {
      send(): Promise<Record<string, unknown>> {
        return Promise.resolve({});
      }
    },
    CreateGuardrailCommand: class {},
    CreateGuardrailVersionCommand: class {},
    DeleteGuardrailCommand: class {},
  };
  const budgets: BudgetsSdk = {
    BudgetsClient: class {
      send(command: unknown): Promise<Record<string, unknown>> {
        sent.push(command as Record<string, unknown>);
        if (!exists && sent.length <= 2) {
          return Promise.reject(new Error("not found"));
        }
        return Promise.resolve({});
      }
    },
    DescribeBudgetCommand: class {
      constructor(input: Record<string, unknown>) {
        Object.assign(this, input);
      }
    },
    CreateBudgetCommand: class {
      constructor(input: Record<string, unknown>) {
        Object.assign(this, input);
      }
    },
    DeleteBudgetCommand: class {
      constructor(input: Record<string, unknown>) {
        Object.assign(this, input);
      }
    },
  };
  const deps = realLifecycleDeps("us-east-1", {
    bedrock,
    budgets,
    accountId: () => "111122223333",
  });
  assert.equal(await deps.budgetExists("bedrock-chatbot-monthly"), true);
  exists = false;
  assert.equal(await deps.budgetExists("bedrock-chatbot-monthly"), false);
  await deps.createBudget(config());
  await deps.deleteBudget("bedrock-chatbot-monthly");
  assert.equal(sent.length, 4);
  assert.equal(sent[1]?.["AccountId"], "111122223333");
  assert.equal(sent[2]?.["AccountId"], "111122223333");
  assert.equal(sent[3]?.["AccountId"], "111122223333");
});

test("realLifecycleDeps: missing SDK loaders raise missing-dependency errors", async () => {
  const mod = await import("node:module");
  const loader = mod.default as unknown as {
    _load: (request: string, ...rest: unknown[]) => unknown;
  };
  const original = loader._load;
  const budgets: BudgetsSdk = {
    BudgetsClient: class {},
    DescribeBudgetCommand: class {},
    CreateBudgetCommand: class {},
    DeleteBudgetCommand: class {},
  };
  const bedrock: BedrockSdk = {
    BedrockClient: class {},
    CreateGuardrailCommand: class {},
    CreateGuardrailVersionCommand: class {},
    DeleteGuardrailCommand: class {},
  };
  loader._load = (request: string, ...rest: unknown[]) => {
    if (request === "@aws-sdk/client-bedrock") {
      throw new Error("missing");
    }
    return original.call(mod.default, request, ...rest);
  };
  try {
    assert.throws(
      () => realLifecycleDeps("us-east-1", { budgets }),
      /missing dependency @aws-sdk\/client-bedrock/,
    );
  } finally {
    loader._load = original;
  }
  loader._load = (request: string, ...rest: unknown[]) => {
    if (request === "@aws-sdk/client-budgets") {
      throw new Error("missing");
    }
    return original.call(mod.default, request, ...rest);
  };
  try {
    assert.throws(
      () => realLifecycleDeps("us-east-1", { bedrock }),
      /missing dependency @aws-sdk\/client-budgets/,
    );
  } finally {
    loader._load = original;
  }
});

test("realLifecycleDeps: account id comes from env, .env, or empty", async () => {
  const seen: unknown[] = [];
  const makeBudgets = (): BudgetsSdk => ({
    BudgetsClient: class {
      send(command: unknown): Promise<Record<string, unknown>> {
        seen.push((command as Record<string, unknown>)["AccountId"]);
        return Promise.resolve({});
      }
    },
    DescribeBudgetCommand: class {
      constructor(input: Record<string, unknown>) {
        Object.assign(this, input);
      }
    },
    CreateBudgetCommand: class {},
    DeleteBudgetCommand: class {},
  });
  const bedrock: BedrockSdk = {
    BedrockClient: class {},
    CreateGuardrailCommand: class {},
    CreateGuardrailVersionCommand: class {},
    DeleteGuardrailCommand: class {},
  };
  const saved = process.env["AWS_ACCOUNT_ID"];
  const originalCwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "lifecycle-account-"));
  try {
    process.env["AWS_ACCOUNT_ID"] = "999900001111";
    await realLifecycleDeps("us-east-1", {
      bedrock,
      budgets: makeBudgets(),
    }).budgetExists("b");
    delete process.env["AWS_ACCOUNT_ID"];
    process.env["AWS_ACCOUNT_ID"] = "";
    await realLifecycleDeps("us-east-1", {
      bedrock,
      budgets: makeBudgets(),
    }).budgetExists("b");
    delete process.env["AWS_ACCOUNT_ID"];
    process.chdir(dir);
    await realLifecycleDeps("us-east-1", {
      bedrock,
      budgets: makeBudgets(),
    }).budgetExists("b");
    writeFileSync(join(dir, ".env"), "AWS_ACCOUNT_ID=222233334444\n");
    await realLifecycleDeps("us-east-1", {
      bedrock,
      budgets: makeBudgets(),
    }).budgetExists("b");
    rmSync(join(dir, ".env"));
    await realLifecycleDeps("us-east-1", {
      bedrock,
      budgets: makeBudgets(),
    }).budgetExists("b");
    writeFileSync(join(dir, ".env"), "OTHER=1\n");
    await realLifecycleDeps("us-east-1", {
      bedrock,
      budgets: makeBudgets(),
    }).budgetExists("b");
    rmSync(join(dir, ".env"));
    await realLifecycleDeps("us-east-1", {
      bedrock,
      budgets: makeBudgets(),
    }).budgetExists("b");
    const dotenvAccount =
      /^AWS_ACCOUNT_ID=(.*)$/m
        .exec(readFileSync(join(originalCwd, ".env"), "utf8"))?.[1]
        ?.trim() ?? "";
    assert.deepEqual(seen, [
      "999900001111",
      dotenvAccount,
      "",
      "222233334444",
      "",
      "",
      "",
    ]);
  } finally {
    process.chdir(originalCwd);
    if (saved === undefined) {
      delete process.env["AWS_ACCOUNT_ID"];
    } else {
      process.env["AWS_ACCOUNT_ID"] = saved;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
