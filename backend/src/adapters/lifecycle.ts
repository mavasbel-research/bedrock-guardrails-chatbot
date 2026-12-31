// AWS resource lifecycle for the local experiment: ensure the experiment
// Guardrail/version and monthly Budget exist, and delete tagged resources.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import {
  missingDependency,
  type GuardrailSummary,
  type LifecycleDestroyResult,
  type LifecycleEnsureResult,
  type LifecyclePort,
  type ResolvedConfig,
} from "@/core/ports";

export const EXPERIMENT_TAG_KEY = "project";
export const EXPERIMENT_TAG_VALUE = "bedrock-guardrails-chatbot";
export const EXPERIMENT_GUARDRAIL_NAME =
  "bedrock-guardrails-chatbot-experiment";

export interface LifecycleDeps {
  listTagged(): Promise<GuardrailSummary[]>;
  createGuardrail(config: ResolvedConfig): Promise<string>;
  deleteGuardrail(id: string): Promise<void>;
  budgetExists(name: string): Promise<boolean>;
  createBudget(config: ResolvedConfig): Promise<void>;
  deleteBudget(name: string): Promise<void>;
}

export interface BedrockSdk {
  BedrockClient: new (options: { region: string }) => {
    send(command: unknown): Promise<Record<string, unknown>>;
  };
  CreateGuardrailCommand: new (input: Record<string, unknown>) => unknown;
  CreateGuardrailVersionCommand: new (
    input: Record<string, unknown>,
  ) => unknown;
  DeleteGuardrailCommand: new (input: Record<string, unknown>) => unknown;
}

export interface BudgetsSdk {
  BudgetsClient: new (options: { region: string }) => {
    send(command: unknown): Promise<Record<string, unknown>>;
  };
  DescribeBudgetCommand: new (input: Record<string, unknown>) => unknown;
  CreateBudgetCommand: new (input: Record<string, unknown>) => unknown;
  DeleteBudgetCommand: new (input: Record<string, unknown>) => unknown;
}

function loadBedrockSdk(): BedrockSdk {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@aws-sdk/client-bedrock") as BedrockSdk;
  } catch {
    throw missingDependency(
      "missing dependency @aws-sdk/client-bedrock; run npm ci to install it",
    );
  }
}

function loadBudgetsSdk(): BudgetsSdk {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@aws-sdk/client-budgets") as BudgetsSdk;
  } catch {
    throw missingDependency(
      "missing dependency @aws-sdk/client-budgets; run npm ci to install it",
    );
  }
}

function accountId(): string {
  const fromEnv = process.env["AWS_ACCOUNT_ID"];
  if (fromEnv !== undefined && fromEnv !== "") {
    return fromEnv;
  }
  try {
    const text = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    const match = text.match(/^AWS_ACCOUNT_ID=(.*)$/m);
    return match?.[1]?.trim() ?? "";
  } catch {
    return "";
  }
}

function policyConfig(config: ResolvedConfig): Record<string, unknown> {
  const configured = config.guardrailDeniedTopics
    .split(",")
    .map((topic) => topic.trim())
    .filter((topic) => topic !== "");
  const topics = configured.length > 0 ? configured : ["InvestmentAdvice"];
  const policies: Record<string, unknown> = {
    topicPolicyConfig: {
      topicsConfig: topics.map((name) => ({
        name,
        type: "DENY",
        definition:
          name === "InvestmentAdvice"
            ? "Investment advice, including whether to buy, sell, or hold stocks or other financial assets."
            : name,
        examples: [name],
      })),
    },
  };
  if (config.guardrailPiiAction === "mask") {
    policies.sensitiveInformationPolicyConfig = {
      piiEntitiesConfig: [
        { type: "EMAIL", action: "ANONYMIZE" },
        { type: "PHONE", action: "ANONYMIZE" },
      ],
    };
  }
  return policies;
}

export function createLifecycleAdapter(deps: LifecycleDeps): LifecyclePort {
  return {
    async ensure(config: ResolvedConfig): Promise<LifecycleEnsureResult> {
      const tagged = await deps.listTagged();
      const existing = tagged.find((item) => item.id === config.guardrailId);
      let guardrailId = existing?.id;
      let createdGuardrail = false;
      if (guardrailId === undefined) {
        guardrailId = await deps.createGuardrail(config);
        createdGuardrail = true;
      }
      let createdBudget = false;
      if (!(await deps.budgetExists(config.budgetName))) {
        await deps.createBudget(config);
        createdBudget = true;
      }
      return { guardrailId, createdGuardrail, createdBudget };
    },
    async destroy(config: ResolvedConfig): Promise<LifecycleDestroyResult> {
      const tagged = await deps.listTagged();
      for (const guardrail of tagged) {
        await deps.deleteGuardrail(guardrail.id);
      }
      let deletedBudget = false;
      if (await deps.budgetExists(config.budgetName)) {
        await deps.deleteBudget(config.budgetName);
        deletedBudget = true;
      }
      return {
        taggedGuardrails: tagged,
        deletedGuardrails: tagged.length,
        deletedBudget,
      };
    },
  };
}

export interface LifecycleSdkOverrides {
  bedrock?: BedrockSdk;
  budgets?: BudgetsSdk;
  accountId?: () => string;
}

export function realLifecycleDeps(
  region: string,
  overrides: LifecycleSdkOverrides = {},
): LifecycleDeps {
  const bedrock = overrides.bedrock ?? loadBedrockSdk();
  const budgets = overrides.budgets ?? loadBudgetsSdk();
  const getAccountId = overrides.accountId ?? accountId;
  const bedrockClient = new bedrock.BedrockClient({ region });
  const budgetsClient = new budgets.BudgetsClient({ region });
  return {
    listTagged: () =>
      createBedrockGuardrailAdapter({ region }).listTagged(
        EXPERIMENT_TAG_KEY,
        EXPERIMENT_TAG_VALUE,
      ),
    async createGuardrail(config) {
      const created = await bedrockClient.send(
        new bedrock.CreateGuardrailCommand({
          ...policyConfig(config),
          name: EXPERIMENT_GUARDRAIL_NAME,
          description: "Experiment guardrail for bedrock-guardrails-chatbot",
          blockedInputMessaging: "Blocked by policy",
          blockedOutputsMessaging: "Blocked by policy",
          tags: [{ key: EXPERIMENT_TAG_KEY, value: EXPERIMENT_TAG_VALUE }],
        }),
      );
      const id = String(created.guardrailId ?? "");
      await bedrockClient.send(
        new bedrock.CreateGuardrailVersionCommand({
          guardrailIdentifier: id,
          description: "v1 experiment",
        }),
      );
      return id;
    },
    async deleteGuardrail(id) {
      await bedrockClient.send(
        new bedrock.DeleteGuardrailCommand({ guardrailIdentifier: id }),
      );
    },
    async budgetExists(name) {
      try {
        await budgetsClient.send(
          new budgets.DescribeBudgetCommand({
            AccountId: getAccountId(),
            BudgetName: name,
          }),
        );
        return true;
      } catch {
        return false;
      }
    },
    async createBudget(config) {
      await budgetsClient.send(
        new budgets.CreateBudgetCommand({
          AccountId: getAccountId(),
          Budget: {
            BudgetName: config.budgetName,
            BudgetLimit: {
              Amount: config.budgetAmount,
              Unit: config.budgetCurrency,
            },
            TimeUnit: "MONTHLY",
            BudgetType: "COST",
            CostFilters: { Service: ["Amazon Bedrock"] },
          },
        }),
      );
    },
    async deleteBudget(name) {
      await budgetsClient.send(
        new budgets.DeleteBudgetCommand({
          AccountId: getAccountId(),
          BudgetName: name,
        }),
      );
    },
  };
}
