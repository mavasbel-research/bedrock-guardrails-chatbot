// Shared component fakes and composition helpers.
// Mirrors the cli.ts runChat/runTeardown composition (pin check, caps,
// converse, classification, exit codes) with every port faked: no AWS,
// no disk writes. Scenario map: S1-S4 guarded chat, S5-S7 config runtime,
// S8-S10 zero-residue exit.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { checkCaps } from "@/core/caps";
import { DEFAULTS } from "@/core/config";
import {
  badInput,
  CliError,
  complianceFailure,
  type ChatPort,
  type ChatRequest,
  type ChatResult,
  type ConfigPort,
  type GuardrailPort,
  type GuardrailSummary,
  type ResolvedConfig,
  type SessionPort,
} from "@/core/ports";

export function makeConfig(
  overrides: Partial<ResolvedConfig> = {},
): ResolvedConfig {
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
    ...overrides,
  };
}

/** Mirrors the cli.ts chat-time pin rule: DRAFT is rejected before any call. */
export function requirePinnedVersion(config: ResolvedConfig): void {
  if (!/^[0-9]+$/.test(config.guardrailVersion)) {
    throw badInput(
      "GUARDRAIL_VERSION",
      `chat needs a pinned numeric version, got ${JSON.stringify(config.guardrailVersion)}`,
    );
  }
}

export interface TurnOutcome {
  code: 0;
  result: ChatResult;
}

/** Mirrors cli.ts runChat composition without stdout or process exit. */
export async function runGuardedTurn(
  prompt: string,
  turns: number,
  config: ResolvedConfig,
  chat: ChatPort,
): Promise<TurnOutcome> {
  requirePinnedVersion(config);
  checkCaps(prompt, turns, config);
  const result = await chat.converse({ prompt, turns }, config);
  if (result.classification === "blocked") {
    throw complianceFailure(
      `guardrail ${config.guardrailId} version ${config.guardrailVersion} intervened`,
    );
  }
  return { code: 0, result };
}

export function fakeChat(
  handler: (request: ChatRequest) => Promise<ChatResult>,
  calls: { count: number },
): ChatPort {
  return {
    async converse(request: ChatRequest): Promise<ChatResult> {
      calls.count += 1;
      return handler(request);
    },
  };
}

export function fakeConfig(config: ResolvedConfig): ConfigPort {
  return {
    load(): ResolvedConfig {
      return config;
    },
  };
}

export function fakeGuardrail(
  summaries: GuardrailSummary[],
  seen: { tag: string },
): GuardrailPort {
  return {
    async listTagged(
      tagKey: string,
      tagValue: string,
    ): Promise<GuardrailSummary[]> {
      seen.tag = `${tagKey}=${tagValue}`;
      return [...summaries];
    },
    async isVersionReady(): Promise<boolean> {
      return true;
    },
  };
}

export function assertExit(
  error: unknown,
  exitCode: 2 | 3 | 4,
  keyOrFragment: string,
): void {
  if (!(error instanceof CliError)) {
    throw new Error(`expected CliError, got ${String(error)}`);
  }
  if (error.exitCode !== exitCode) {
    throw new Error(`expected exit ${exitCode}, got ${error.exitCode}`);
  }
  if (!error.message.includes(keyOrFragment)) {
    throw new Error(
      `message ${JSON.stringify(error.message)} misses ${JSON.stringify(keyOrFragment)}`,
    );
  }
}

/** Fake SessionPort rejecting every call unless the test scripts it. */
export function fakeSessions(
  overrides: Partial<SessionPort> = {},
): SessionPort {
  const unexpected = (name: string) => async (): Promise<never> => {
    throw new Error(`unexpected SessionPort.${name} call`);
  };
  return {
    create: overrides.create ?? unexpected("create"),
    list: overrides.list ?? unexpected("list"),
    get: overrides.get ?? unexpected("get"),
    appendTurn: overrides.appendTurn ?? unexpected("appendTurn"),
    rename: overrides.rename ?? unexpected("rename"),
    delete: overrides.delete ?? unexpected("delete"),
  };
}

/** Temp Vite-dist-like fixture for static serving tests. */
export function makeDistFixture(
  files: Record<string, string> = {
    "index.html": "<!doctype html><h1>Experiment Chat</h1>",
    "styles.css": "body { color: white; }",
    "app.js": "fetch('/api/chat');",
    "assets/app.js": "fetch('/api/chat');",
    "assets/app.svg": "<svg></svg>",
    "assets/font.woff2": "font",
    "assets/logo.png": "png",
  },
): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "web-dist-"));
  for (const [relative, content] of Object.entries(files)) {
    const target = join(dir, relative);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return {
    dir,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
