// Pure config loader: env record plus allowlist snapshot into ResolvedConfig.
// No file or network I/O here; adapters read the files. Every failure names
// the exact key and maps to exit 2.

import {
  badInput,
  type ModelAllowlist,
  type ResolvedConfig,
} from "@/core/ports";

export const DEFAULT_ALLOWLIST_SOURCE = "config/model-allowlist.json";

// Experiment Guardrail created in step 7; pinned here per the step 8 brief.
export const DEFAULTS = {
  awsRegion: "us-east-1",
  bedrockModelId: "amazon.nova-micro-v1:0",
  guardrailId: "95xday5c95ho",
  guardrailVersion: "1",
  guardrailDeniedTopics: "",
  guardrailPiiAction: "mask",
  guardrailContentThreshold: "",
  maxTurns: 3,
  maxTokens: 512,
  budgetName: "bedrock-chatbot-monthly",
  budgetAmount: "10",
  budgetCurrency: "USD",
  sessionDbPath: "store/sessions.db",
  webDistDir: "../frontend/dist",
} as const;

export type EnvRecord = Record<string, string | undefined>;

function pick(
  env: EnvRecord,
  name: string,
  fallback: string,
): { value: string; explicit: boolean } {
  const raw = env[name];
  if (raw === undefined || raw === "") {
    return { value: fallback, explicit: false };
  }
  return { value: raw, explicit: true };
}

function pickInt(env: EnvRecord, name: string, fallback: number): number {
  const { value, explicit } = pick(env, name, String(fallback));
  const parsed = Number.parseInt(value, 10);
  if (!explicit) {
    return fallback;
  }
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw badInput(
      name,
      `must be a positive integer, got ${JSON.stringify(value)}`,
    );
  }
  return parsed;
}

export function load_config(
  env: EnvRecord,
  allowlist: ModelAllowlist,
  allowlistSource: string = DEFAULT_ALLOWLIST_SOURCE,
): ResolvedConfig {
  const awsRegion = pick(env, "AWS_REGION", DEFAULTS.awsRegion).value;
  if (!/^[a-z]{2}-[a-z-]+-\d$/.test(awsRegion)) {
    throw badInput(
      "AWS_REGION",
      `must look like us-east-1, got ${JSON.stringify(awsRegion)}`,
    );
  }

  const fallbackModel =
    allowlist.defaultModel !== ""
      ? allowlist.defaultModel
      : DEFAULTS.bedrockModelId;
  const bedrockModelId = pick(env, "BEDROCK_MODEL_ID", fallbackModel).value;
  if (
    allowlist.textModels.length > 0 &&
    !allowlist.textModels.includes(bedrockModelId)
  ) {
    throw badInput(
      "BEDROCK_MODEL_ID",
      `unknown model ${JSON.stringify(bedrockModelId)}; not in ${allowlistSource}`,
    );
  }

  const guardrailId = pick(env, "GUARDRAIL_ID", DEFAULTS.guardrailId).value;
  if (!/^[a-zA-Z0-9]{1,64}$/.test(guardrailId)) {
    throw badInput(
      "GUARDRAIL_ID",
      `must be 1-64 letters or digits, got ${JSON.stringify(guardrailId)}`,
    );
  }

  const guardrailVersion = pick(
    env,
    "GUARDRAIL_VERSION",
    DEFAULTS.guardrailVersion,
  ).value;
  if (!/^(DRAFT|[0-9]+)$/.test(guardrailVersion)) {
    throw badInput(
      "GUARDRAIL_VERSION",
      `must be DRAFT or a numeric version, got ${JSON.stringify(guardrailVersion)}`,
    );
  }

  const guardrailDeniedTopics = pick(
    env,
    "GUARDRAIL_DENIED_TOPICS",
    DEFAULTS.guardrailDeniedTopics,
  ).value;

  const guardrailPiiAction = pick(
    env,
    "GUARDRAIL_PII_ACTION",
    DEFAULTS.guardrailPiiAction,
  ).value;
  if (guardrailPiiAction !== "mask" && guardrailPiiAction !== "block") {
    throw badInput(
      "GUARDRAIL_PII_ACTION",
      `must be "mask" or "block", got ${JSON.stringify(guardrailPiiAction)}`,
    );
  }

  const guardrailContentThreshold = pick(
    env,
    "GUARDRAIL_CONTENT_THRESHOLD",
    DEFAULTS.guardrailContentThreshold,
  ).value;
  if (
    guardrailContentThreshold !== "" &&
    guardrailContentThreshold !== "none" &&
    guardrailContentThreshold !== "low" &&
    guardrailContentThreshold !== "medium" &&
    guardrailContentThreshold !== "high"
  ) {
    throw badInput(
      "GUARDRAIL_CONTENT_THRESHOLD",
      `must be empty or one of none|low|medium|high, got ${JSON.stringify(guardrailContentThreshold)}`,
    );
  }

  const maxTurns = pickInt(env, "MAX_TURNS", DEFAULTS.maxTurns);
  const maxTokens = pickInt(env, "MAX_TOKENS", DEFAULTS.maxTokens);

  const budgetName = pick(env, "BUDGET_NAME", DEFAULTS.budgetName).value;

  const budgetAmount = pick(env, "BUDGET_AMOUNT", DEFAULTS.budgetAmount).value;
  if (!/^\d+(\.\d+)?$/.test(budgetAmount) || Number(budgetAmount) <= 0) {
    throw badInput(
      "BUDGET_AMOUNT",
      `must be a positive number, got ${JSON.stringify(budgetAmount)}`,
    );
  }

  const budgetCurrency = pick(
    env,
    "BUDGET_CURRENCY",
    DEFAULTS.budgetCurrency,
  ).value;
  if (!/^[A-Z]{3}$/.test(budgetCurrency)) {
    throw badInput(
      "BUDGET_CURRENCY",
      `must be a 3-letter code like USD, got ${JSON.stringify(budgetCurrency)}`,
    );
  }

  const sessionDbPath = pick(
    env,
    "SESSION_DB_PATH",
    DEFAULTS.sessionDbPath,
  ).value;
  if (sessionDbPath.includes("\0")) {
    throw badInput("SESSION_DB_PATH", "must not contain a NUL byte");
  }

  const webDistDir = pick(env, "WEB_DIST_DIR", DEFAULTS.webDistDir).value;
  if (webDistDir.includes("\0")) {
    throw badInput("WEB_DIST_DIR", "must not contain a NUL byte");
  }

  return {
    awsRegion,
    bedrockModelId,
    guardrailId,
    guardrailVersion,
    guardrailDeniedTopics,
    guardrailPiiAction,
    guardrailContentThreshold,
    maxTurns,
    maxTokens,
    budgetName,
    budgetAmount,
    budgetCurrency,
    sessionDbPath,
    webDistDir,
  };
}
