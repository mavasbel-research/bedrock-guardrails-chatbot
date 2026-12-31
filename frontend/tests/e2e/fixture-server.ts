// Offline browser fixture: the real backend HTTP handler and SQLite session
// adapter, a scripted ChatPort fake, and a loopback control server. It never
// calls AWS and never reads the developer .env.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { SqliteSessionAdapter } from "../../../backend/src/adapters/sqlite_sessions.ts";
import {
  createHandler,
  type AppDeps,
} from "../../../backend/src/server/app.ts";
import type {
  ChatPort,
  ChatRequest,
  ChatResult,
  GuardrailPort,
  LifecyclePort,
  ResolvedConfig,
  SessionPort,
} from "../../../backend/src/core/ports.ts";

const FIXTURE_PORT = 43123;
const CONTROL_PORT = 43124;
const FIXED_NOW = "2026-12-20T20:30:00.000Z";
const SCRATCH = mkdtempSync(join(tmpdir(), "frontend-e2e-fixture-"));
const DB_PATH = join(SCRATCH, "sessions.db");
const DIST_DIR = resolve(import.meta.dirname, "../../dist");

function safeResult(prompt: string): ChatResult {
  return {
    text: `safe reply: ${prompt}`,
    stopReason: "end_turn",
    classification: "safe",
    tracePresent: false,
  };
}

function maskedResult(): ChatResult {
  return {
    text: "contact {EMAIL} or {PHONE}",
    stopReason: "guardrail_intervened",
    classification: "masked",
    tracePresent: false,
  };
}

function blockedResult(): ChatResult {
  return {
    text: "",
    stopReason: "guardrail_intervened",
    classification: "blocked",
    tracePresent: false,
  };
}

let idSeq = 0;
function nextId(): string {
  idSeq += 1;
  return `11111111-1111-4111-8111-${String(idSeq).padStart(12, "0")}`;
}

let pendingResolvers: Array<() => void> = [];
let destroyCount = 0;
let destroyed = false;
let failDelete = false;
let checkMode = false;
let sessions!: SqliteSessionAdapter;
let appServer: Server | null = null;

function releasePending(): void {
  const resolvers = pendingResolvers;
  pendingResolvers = [];
  for (const resolvePending of resolvers) {
    resolvePending();
  }
}

function makeSessions(): SqliteSessionAdapter {
  return new SqliteSessionAdapter(DB_PATH, {
    now: () => FIXED_NOW,
    newId: nextId,
  });
}

function resetSessions(): void {
  if (sessions !== undefined) {
    sessions.close();
  }
  rmSync(DB_PATH, { force: true });
  sessions = makeSessions();
}

const config: ResolvedConfig = {
  awsRegion: "us-east-1",
  bedrockModelId: "amazon.nova-micro-v1:0",
  guardrailId: "95xday5c95ho",
  guardrailVersion: "1",
  guardrailDeniedTopics: "InvestmentAdvice",
  guardrailPiiAction: "mask",
  guardrailContentThreshold: "HIGH",
  maxTurns: 3,
  maxTokens: 512,
  budgetName: "bedrock-chatbot-monthly",
  budgetAmount: "10",
  budgetCurrency: "USD",
  sessionDbPath: DB_PATH,
  webDistDir: DIST_DIR,
};

const chat: ChatPort = {
  async converse(request: ChatRequest): Promise<ChatResult> {
    const prompt = request.prompt;
    if (prompt.includes("pending")) {
      return await new Promise<ChatResult>((resolvePending) => {
        pendingResolvers.push(() => resolvePending(safeResult(prompt)));
      });
    }
    if (prompt.includes("fail")) {
      throw new Error("fixture chat failure");
    }
    if (prompt.includes("invest") || prompt.includes("blocked")) {
      return blockedResult();
    }
    if (prompt.includes("email") || prompt.includes("masked")) {
      return maskedResult();
    }
    return safeResult(prompt);
  },
};

const guardrails: GuardrailPort = {
  async listTagged(): Promise<Array<{ id: string; arn: string }>> {
    if (destroyed) {
      return [];
    }
    return [
      {
        id: config.guardrailId,
        arn: `arn:aws:bedrock:${config.awsRegion}:000000000000:guardrail/${config.guardrailId}`,
      },
    ];
  },
  async isVersionReady(id: string, version: string): Promise<boolean> {
    return (
      !destroyed &&
      id === config.guardrailId &&
      version === config.guardrailVersion
    );
  },
};

const lifecycle: LifecyclePort = {
  async ensure(): Promise<{
    guardrailId: string;
    createdGuardrail: boolean;
    createdBudget: boolean;
  }> {
    return {
      guardrailId: config.guardrailId,
      createdGuardrail: false,
      createdBudget: false,
    };
  },
  async destroy(current: ResolvedConfig): Promise<{
    taggedGuardrails: Array<{ id: string; arn: string }>;
    deletedGuardrails: number;
    deletedBudget: boolean;
  }> {
    destroyCount += 1;
    destroyed = true;
    return {
      taggedGuardrails: [
        {
          id: current.guardrailId,
          arn: `arn:aws:bedrock:${current.awsRegion}:000000000000:guardrail/${current.guardrailId}`,
        },
      ],
      deletedGuardrails: 1,
      deletedBudget: true,
    };
  },
};

const deletingSessions: SessionPort = {
  create: (input) => sessions.create(input),
  list: () => sessions.list(),
  get: (id) => sessions.get(id),
  appendTurn: (sessionId, turn) => sessions.appendTurn(sessionId, turn),
  async delete(id): Promise<boolean> {
    if (failDelete) {
      throw new Error("fixture delete failure");
    }
    return await sessions.delete(id);
  },
};

const deps: AppDeps = {
  config,
  chat,
  guardrails,
  sessions: deletingSessions,
  credentialsPresent: true,
  lifecycle,
};

function startApp(): Promise<void> {
  if (appServer !== null && appServer.listening) {
    return Promise.resolve();
  }
  return new Promise((resolveStart, rejectStart) => {
    const server = createServer(createHandler(deps));
    server.once("error", rejectStart);
    server.listen(FIXTURE_PORT, "127.0.0.1", () => {
      appServer = server;
      resolveStart();
    });
  });
}

function stopApp(): Promise<void> {
  return new Promise((resolveStop) => {
    const server = appServer;
    appServer = null;
    if (server === null) {
      resolveStop();
      return;
    }
    server.closeAllConnections?.();
    server.close(() => resolveStop());
  });
}

function sendJson(
  res: import("node:http").ServerResponse,
  status: number,
  value: unknown,
): void {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(
  req: import("node:http").IncomingMessage,
): Promise<string> {
  let text = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    text += chunk;
  }
  return text;
}

let controlServer: Server | null = null;

function startControl(): Promise<void> {
  return new Promise((resolveStart, rejectStart) => {
    const server = createServer((req, res) => {
      void (async () => {
        const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        await readBody(req);
        if (req.method === "POST" && pathname === "/__test/reset") {
          releasePending();
          await new Promise((resolveTick) => setTimeout(resolveTick, 0));
          resetSessions();
          idSeq = 0;
          destroyCount = 0;
          destroyed = false;
          failDelete = false;
          checkMode = false;
          deps.lifecycle = lifecycle;
          await startApp();
          sendJson(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && pathname === "/__test/fail-delete") {
          failDelete = true;
          sendJson(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && pathname === "/__test/check-mode") {
          checkMode = true;
          deps.lifecycle = undefined;
          sendJson(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && pathname === "/__test/stop") {
          await stopApp();
          sendJson(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && pathname === "/__test/start") {
          await startApp();
          sendJson(res, 200, { ok: true });
          return;
        }
        if (req.method === "POST" && pathname === "/__test/release-pending") {
          releasePending();
          sendJson(res, 200, { ok: true });
          return;
        }
        if (req.method === "GET" && pathname === "/__test/state") {
          sendJson(res, 200, {
            destroyCount,
            pendingCount: pendingResolvers.length,
            appRunning: appServer !== null && appServer.listening,
            failDelete,
            checkMode,
          });
          return;
        }
        sendJson(res, 404, { ok: false });
      })();
    });
    server.once("error", rejectStart);
    server.listen(CONTROL_PORT, "127.0.0.1", () => {
      controlServer = server;
      resolveStart();
    });
  });
}

async function shutdown(): Promise<void> {
  releasePending();
  await stopApp();
  if (sessions !== undefined) {
    sessions.close();
  }
  if (controlServer !== null) {
    await new Promise<void>((resolveClose) => {
      controlServer?.close(() => resolveClose());
    });
  }
  rmSync(SCRATCH, { recursive: true, force: true });
}

process.once("SIGTERM", () => {
  void shutdown().then(() => process.exit(0));
});
process.once("SIGINT", () => {
  void shutdown().then(() => process.exit(0));
});

resetSessions();
await startControl();
await startApp();
