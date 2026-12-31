// BedrockChatAdapter: sends Converse with explicit maxTokens and a pinned
// guardrailConfig {guardrailIdentifier, guardrailVersion}. The AWS SDK is
// loaded lazily so `--help` and offline validation work without it; a missing
// package maps to exit 3. Trace values are read in memory for classification
// only and never written anywhere.

import { classify, type ConverseResultLike } from "@/core/classify";
import {
  badInput,
  CliError,
  missingDependency,
  type ChatPort,
  type ChatRequest,
  type ChatResult,
  type ResolvedConfig,
} from "@/core/ports";

export interface ConverseInput {
  modelId: string;
  messages: Array<{
    role: string;
    content: Array<{ text: string }>;
  }>;
  inferenceConfig: { maxTokens: number };
  guardrailConfig: {
    guardrailIdentifier: string;
    guardrailVersion: string;
    trace: string;
  };
}

export interface ConverseResponseLike extends ConverseResultLike {
  output?: {
    message?: { content?: Array<{ text?: string }> };
  };
}

export type SendFn = (input: ConverseInput) => Promise<ConverseResponseLike>;

interface RuntimeSdk {
  BedrockRuntimeClient: new (options: { region: string }) => {
    send(command: unknown): Promise<ConverseResponseLike>;
  };
  ConverseCommand: new (input: ConverseInput) => unknown;
}

function loadRuntimeSdk(): RuntimeSdk {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@aws-sdk/client-bedrock-runtime") as RuntimeSdk;
  } catch {
    throw missingDependency(
      "missing dependency @aws-sdk/client-bedrock-runtime; " +
        "run npm ci to install it (action: install dependency)",
    );
  }
}

export function buildConverseInput(
  request: ChatRequest,
  config: ResolvedConfig,
): ConverseInput {
  const history = request.history ?? [];
  const messages: ConverseInput["messages"] = [];
  for (const message of history) {
    if (message.text === "") {
      throw badInput("history", "history message text must be non-empty");
    }
    messages.push({ role: message.role, content: [{ text: message.text }] });
  }
  messages.push({ role: "user", content: [{ text: request.prompt }] });
  return {
    modelId: config.bedrockModelId,
    messages,
    inferenceConfig: { maxTokens: config.maxTokens },
    guardrailConfig: {
      guardrailIdentifier: config.guardrailId,
      guardrailVersion: config.guardrailVersion,
      trace: "enabled",
    },
  };
}

function extractText(response: ConverseResponseLike): string {
  const blocks = response.output?.message?.content ?? [];
  return blocks
    .map((block) => block.text ?? "")
    .join("")
    .trim();
}

function denialMessage(action: string, config: ResolvedConfig): string {
  return (
    `AWS denied ${action} in ${config.awsRegion} ` +
    `(model ${config.bedrockModelId}); check credentials and model access`
  );
}

export function createBedrockChatAdapter(overrides?: {
  send?: SendFn;
}): ChatPort {
  return {
    async converse(
      request: ChatRequest,
      config: ResolvedConfig,
    ): Promise<ChatResult> {
      const input = buildConverseInput(request, config);
      let response: ConverseResponseLike;
      try {
        if (overrides?.send !== undefined) {
          response = await overrides.send(input);
        } else {
          const sdk = loadRuntimeSdk();
          const client = new sdk.BedrockRuntimeClient({
            region: config.awsRegion,
          });
          response = await client.send(new sdk.ConverseCommand(input));
        }
      } catch (error) {
        if (error instanceof CliError) {
          throw error;
        }
        const name =
          error instanceof Error ? error.constructor.name : "UnknownError";
        const message = error instanceof Error ? error.message : String(error);
        const lowered = `${name} ${message}`.toLowerCase();
        if (
          lowered.includes("accessdenied") ||
          lowered.includes("access denied") ||
          lowered.includes("unauthorized") ||
          lowered.includes("forbidden") ||
          lowered.includes("not authorized")
        ) {
          throw new CliError(3, denialMessage("bedrock:Converse", config));
        }
        if (
          name.includes("ModuleNotFound") ||
          message.includes("Cannot find module")
        ) {
          throw missingDependency(
            "missing dependency @aws-sdk/client-bedrock-runtime; " +
              "run npm ci to install it (action: install dependency)",
          );
        }
        throw new CliError(
          3,
          `bedrock:Converse failed in ${config.awsRegion}: ${message}`,
        );
      }
      const text = extractText(response);
      const stopReason = response.stopReason ?? "unknown";
      const classification = classify({ stopReason, text });
      const tracePresent =
        response.trace !== undefined &&
        response.trace !== null &&
        typeof response.trace === "object" &&
        response.trace.guardrail !== undefined &&
        response.trace.guardrail !== null;
      return {
        text,
        stopReason,
        classification,
        tracePresent,
      };
    },
  };
}
