// BedrockGuardrailAdapter: lists Guardrails carrying a tag behind the
// GuardrailPort. Lazy SDK load keeps offline paths working; a missing package
// or an AWS denial maps to exit 3 naming the action.

import {
  CliError,
  missingDependency,
  type GuardrailPort,
  type GuardrailSummary,
} from "@/core/ports";

interface ControlSdk {
  BedrockClient: new (options: { region: string }) => {
    send(command: unknown): Promise<Record<string, unknown>>;
  };
  ListGuardrailsCommand: new (input: Record<string, unknown>) => unknown;
  ListTagsForResourceCommand: new (input: Record<string, unknown>) => unknown;
  GetGuardrailCommand: new (input: Record<string, unknown>) => unknown;
}

function loadControlSdk(): ControlSdk {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@aws-sdk/client-bedrock") as ControlSdk;
  } catch {
    throw missingDependency(
      "missing dependency @aws-sdk/client-bedrock; " +
        "run npm ci to install it (action: install dependency)",
    );
  }
}

export function tagMapFromList(
  tags:
    | Record<string, string>
    | Array<{ key?: string; value?: string }>
    | undefined,
): Record<string, string> {
  if (tags === undefined) {
    return {};
  }
  if (Array.isArray(tags)) {
    return Object.fromEntries(
      tags
        .filter((tag) => tag.key !== undefined)
        .map((tag) => [tag.key as string, tag.value ?? ""]),
    );
  }
  return tags;
}

export interface GuardrailControlDeps {
  sendList(input: Record<string, unknown>): Promise<{
    guardrails?: Array<{ id?: string; arn?: string }>;
    nextToken?: string;
  }>;
  sendTags(resourceARN: string): Promise<{
    tags?: Record<string, string> | Array<{ key?: string; value?: string }>;
  }>;
  sendGet?(input: Record<string, unknown>): Promise<{ status?: string }>;
}

function realControlDeps(region: string): GuardrailControlDeps {
  const sdk = loadControlSdk();
  const client = new sdk.BedrockClient({ region });
  return {
    sendList: (input) =>
      client.send(new sdk.ListGuardrailsCommand(input)) as Promise<{
        guardrails?: Array<{ id?: string; arn?: string }>;
        nextToken?: string;
      }>,
    sendTags: (resourceARN) =>
      client.send(
        new sdk.ListTagsForResourceCommand({ resourceARN }),
      ) as Promise<{
        tags?: Record<string, string> | Array<{ key?: string; value?: string }>;
      }>,
    sendGet: (input) =>
      client.send(new sdk.GetGuardrailCommand(input)) as Promise<{
        status?: string;
      }>,
  };
}

async function versionReadyReal(
  region: string,
  id: string,
  version: string,
  control?: GuardrailControlDeps,
): Promise<boolean> {
  try {
    const deps = control ?? realControlDeps(region);
    if (deps.sendGet === undefined) {
      return false;
    }
    const result = await deps.sendGet({
      guardrailIdentifier: id,
      guardrailVersion: version,
    });
    return result.status === "READY";
  } catch {
    return false;
  }
}

async function listTaggedReal(
  region: string,
  tagKey: string,
  tagValue: string,
  control?: GuardrailControlDeps,
): Promise<GuardrailSummary[]> {
  const deps = control ?? realControlDeps(region);
  const found: GuardrailSummary[] = [];
  let nextToken: string | undefined;
  try {
    do {
      const page = await deps.sendList({ maxResults: 50, nextToken });
      for (const guardrail of page.guardrails ?? []) {
        if (guardrail.id === undefined || guardrail.arn === undefined) {
          continue;
        }
        const tags = await deps.sendTags(guardrail.arn);
        if (tagMapFromList(tags.tags)[tagKey] === tagValue) {
          found.push({ id: guardrail.id, arn: guardrail.arn });
        }
      }
      nextToken = page.nextToken;
    } while (nextToken !== undefined);
  } catch (error) {
    if (error instanceof CliError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new CliError(
      3,
      `AWS denied bedrock:ListGuardrails in ${region}: ${message} ` +
        `(action: bedrock:ListGuardrails)`,
    );
  }
  return found;
}

export function createBedrockGuardrailAdapter(overrides?: {
  region?: string;
  list?: (tagKey: string, tagValue: string) => Promise<GuardrailSummary[]>;
  versionReady?: (id: string, version: string) => Promise<boolean>;
  control?: GuardrailControlDeps;
}): GuardrailPort {
  return {
    async listTagged(
      tagKey: string,
      tagValue: string,
    ): Promise<GuardrailSummary[]> {
      if (overrides?.list !== undefined) {
        return overrides.list(tagKey, tagValue);
      }
      return listTaggedReal(
        overrides?.region ?? "us-east-1",
        tagKey,
        tagValue,
        overrides?.control,
      );
    },
    async isVersionReady(id: string, version: string): Promise<boolean> {
      if (overrides?.versionReady !== undefined) {
        return overrides.versionReady(id, version);
      }
      return versionReadyReal(
        overrides?.region ?? "us-east-1",
        id,
        version,
        overrides?.control,
      );
    },
  };
}
