// Composition root: parses args, wires adapters behind ports, enforces caps.
// Owns no policy; every rule lives in core. Exit codes: 0 success,
// 2 bad input naming the key, 3 missing dependency or AWS denial with the ARN
// or action, 4 compliance failure (guardrail blocked the turn).

import { createBedrockChatAdapter } from "@/adapters/bedrock_chat";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import { EnvConfigAdapter } from "@/adapters/env_config";
import {
  EXPERIMENT_TAG_KEY,
  EXPERIMENT_TAG_VALUE,
  formatTeardownReport,
  planTeardown,
} from "@/adapters/teardown";
import { checkCaps } from "@/core/caps";
import {
  badInput,
  CliError,
  complianceFailure,
  type ChatPort,
  type GuardrailPort,
} from "@/core/ports";

const USAGE = `bedrock-guardrails-chatbot

Usage:
  cli chat --prompt "<text>" [--turns N]     Send one guarded chat turn
  cli teardown --prove                        List tagged resources and report (check mode only)
  cli --help | chat --help | teardown --prove --help

Exit codes: 0 success, 2 bad input naming the key,
  3 missing dependency or AWS denial with the ARN or action,
  4 compliance failure (guardrail blocked the turn).
`;

const CHAT_HELP = `chat --prompt "<text>" [--turns N]

Sends one guarded chat turn with explicit maxTokens and the pinned
guardrailConfig {guardrailIdentifier, guardrailVersion}.

  --prompt "<text>"   Required. Prompt text; estimated tokens (ceil(chars/4))
                      over MAX_TOKENS exits 2 naming MAX_TOKENS.
  --turns N           Default 1. Over MAX_TURNS exits 2 naming MAX_TURNS.
  --help              Show this help and exit 0.

A blocked turn prints the blocked message with stopReason and exits 4.
`;

const TEARDOWN_HELP = `teardown --prove

Check mode only: lists Guardrails tagged
${EXPERIMENT_TAG_KEY}=${EXPERIMENT_TAG_VALUE} and reports what would be
deleted. Never deletes anything in this build; deletion runs in step 14.

  --prove   Required. Without it, exits 2 naming --prove.
  --help    Show this help and exit 0.
`;

function flagValue(args: string[], name: string): string | undefined {
  const flag = `--${name}`;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === flag) {
      return args[index + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(`--${name}`);
}

export interface CliPorts {
  chat?: ChatPort;
  guardrails?: GuardrailPort;
}

export async function runChat(
  args: string[],
  ports?: CliPorts,
): Promise<number> {
  if (hasFlag(args, "help")) {
    console.log(CHAT_HELP);
    return 0;
  }
  const prompt = flagValue(args, "prompt");
  if (prompt === undefined || prompt === "") {
    console.error('chat requires --prompt "<text>"');
    return 2;
  }
  const turnsRaw = flagValue(args, "turns") ?? "1";
  const turns = Number.parseInt(turnsRaw, 10);
  if (!Number.isInteger(turns) || turns < 1) {
    console.error(
      `--turns: must be a positive integer, got ${JSON.stringify(turnsRaw)}`,
    );
    return 2;
  }

  const config = new EnvConfigAdapter().load();
  if (!/^[0-9]+$/.test(config.guardrailVersion)) {
    throw badInput(
      "GUARDRAIL_VERSION",
      `chat needs a pinned numeric version, got ${JSON.stringify(config.guardrailVersion)}`,
    );
  }
  checkCaps(prompt, turns, config);

  const chat = ports?.chat ?? createBedrockChatAdapter();
  const result = await chat.converse({ prompt, turns }, config);
  if (result.classification === "blocked") {
    console.log(
      `Blocked by guardrail ${config.guardrailId} ` +
        `version ${config.guardrailVersion} (stopReason=${result.stopReason}).`,
    );
    console.log(`stopReason=${result.stopReason}`);
    console.log("classification=blocked");
    throw complianceFailure(
      `guardrail ${config.guardrailId} version ${config.guardrailVersion} intervened`,
    );
  }
  if (result.text !== "") {
    console.log(result.text);
  }
  console.log(`stopReason=${result.stopReason}`);
  console.log(`classification=${result.classification}`);
  return 0;
}

export async function runTeardown(
  args: string[],
  ports?: CliPorts,
): Promise<number> {
  if (hasFlag(args, "help")) {
    console.log(TEARDOWN_HELP);
    return 0;
  }
  if (!hasFlag(args, "prove")) {
    console.error("teardown requires --prove");
    return 2;
  }
  const config = new EnvConfigAdapter().load();
  const port =
    ports?.guardrails ??
    createBedrockGuardrailAdapter({ region: config.awsRegion });
  const found = await planTeardown(port);
  console.log(formatTeardownReport(found));
  console.log(`region=${config.awsRegion}`);
  return 0;
}

export async function runCommand(
  args: string[],
  ports?: CliPorts,
): Promise<number> {
  if (args.length === 0 || args[0] === "--help") {
    console.log(USAGE);
    return 0;
  }
  const [command, ...rest] = args;
  try {
    switch (command) {
      case "chat":
        return await runChat(rest, ports);
      case "teardown":
        return await runTeardown(rest, ports);
      case "guardrail":
        console.error(
          "guardrail lifecycle lives in the step 7 scripts, not this build; " +
            "see the plan step 7 returns for IDs " +
            `(${EXPERIMENT_TAG_KEY}=${EXPERIMENT_TAG_VALUE})`,
        );
        return 2;
      default:
        console.error(`unknown command: ${command}`);
        console.log(USAGE);
        return 2;
    }
  } catch (error) {
    if (error instanceof CliError) {
      console.error(error.message);
      return error.exitCode;
    }
    throw error;
  }
}

export async function main(): Promise<number> {
  return runCommand(process.argv.slice(2));
}

export function launch(): Promise<void> {
  return main()
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
}

if (process.argv.slice(1).some((arg) => arg.endsWith("cli.ts"))) {
  launch();
}
