// Domain ports: abstractions every adapter implements. No I/O here.
//
// Exit codes (authoritative, plan step 8):
//   0 success, 2 bad input naming the key,
//   3 missing dependency or AWS denial with the ARN or action,
//   4 compliance failure.

export type Classification = "safe" | "blocked" | "masked";

export interface ResolvedConfig {
  awsRegion: string;
  bedrockModelId: string;
  guardrailId: string;
  guardrailVersion: string;
  guardrailDeniedTopics: string;
  guardrailPiiAction: string;
  guardrailContentThreshold: string;
  maxTurns: number;
  maxTokens: number;
  budgetName: string;
  budgetAmount: string;
  budgetCurrency: string;
  sessionDbPath: string;
  webDistDir: string;
}

export interface ModelAllowlist {
  defaultModel: string;
  textModels: string[];
}

export type TurnClassification = "safe" | "blocked" | "masked";

export interface HistoryMessage {
  role: "user" | "assistant";
  text: string;
}

export interface TurnRecord {
  seq: number;
  prompt: string;
  reply: string | null;
  classification: TurnClassification;
  stopReason: string;
  createdAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turnCount: number;
}

export interface SessionRecord extends SessionSummary {
  turns: TurnRecord[];
}

export interface SessionPort {
  create(input: {
    title: string;
    firstTurn: {
      prompt: string;
      reply: string | null;
      classification: TurnClassification;
      stopReason: string;
    };
  }): Promise<SessionRecord>;
  list(): Promise<SessionSummary[]>;
  get(id: string): Promise<SessionRecord | null>;
  appendTurn(
    sessionId: string,
    turn: Omit<TurnRecord, "seq" | "createdAt">,
  ): Promise<SessionRecord | null>;
  rename(id: string, title: string): Promise<SessionRecord | null>;
  delete(id: string): Promise<boolean>;
}

export interface ChatRequest {
  prompt: string;
  turns: number;
  history?: HistoryMessage[];
}

export interface ChatResult {
  text: string;
  stopReason: string;
  classification: Classification;
  tracePresent: boolean;
}

export interface ChatPort {
  converse(request: ChatRequest, config: ResolvedConfig): Promise<ChatResult>;
}

export interface ConfigPort {
  load(): ResolvedConfig;
}

export interface GuardrailSummary {
  id: string;
  arn: string;
}

export interface GuardrailPort {
  listTagged(tagKey: string, tagValue: string): Promise<GuardrailSummary[]>;
  isVersionReady(id: string, version: string): Promise<boolean>;
}

export interface CredentialsPort {
  present(): boolean;
}

export interface LifecycleEnsureResult {
  guardrailId: string;
  createdGuardrail: boolean;
  createdBudget: boolean;
}

export interface LifecycleDestroyResult {
  taggedGuardrails: GuardrailSummary[];
  deletedGuardrails: number;
  deletedBudget: boolean;
}

export interface LifecyclePort {
  ensure(config: ResolvedConfig): Promise<LifecycleEnsureResult>;
  destroy(config: ResolvedConfig): Promise<LifecycleDestroyResult>;
}

export class CliError extends Error {
  readonly exitCode: 2 | 3 | 4;
  readonly key?: string;

  constructor(exitCode: 2 | 3 | 4, message: string, key?: string) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
    if (key !== undefined) {
      this.key = key;
    }
  }
}

export function badInput(key: string, message: string): CliError {
  return new CliError(2, `${key}: ${message}`, key);
}

export function missingDependency(message: string): CliError {
  return new CliError(3, message);
}

export function complianceFailure(message: string): CliError {
  return new CliError(4, message);
}
