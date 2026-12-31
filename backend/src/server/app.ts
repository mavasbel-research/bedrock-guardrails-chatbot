// Inbound HTTP adapter: Hono routes map API paths onto application use cases
// and outbound ports. Hono owns the web-standard Request/Response, routing,
// method matching and body-size middleware; this module owns serialization
// and maps CliError exit codes onto HTTP statuses. Validation, caps,
// guardrail and session policy live in core and application modules.
// The backend proxies all AWS calls; .env values and credentials are never
// serialized into responses.

import { getRequestListener } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { buildStatelessChatRequest, converseGuarded } from "@/application/chat";
import { checkResources, runTeardown } from "@/application/resources";
import {
  appendSessionTurn,
  createSessionWithFirstTurn,
  renameSessionTitle,
} from "@/application/sessions";
import { buildStatusReport } from "@/application/status";
import {
  badInput,
  type ChatPort,
  type GuardrailPort,
  type LifecyclePort,
  type ResolvedConfig,
  type SessionPort,
} from "@/core/ports";
import { validateSessionId } from "@/core/session";
import { errorResponse } from "@/server/errors";
import { MAX_BODY_BYTES, parseJsonObject } from "@/server/request";
import { serveStatic } from "@/server/static";

export {
  hasAwsCredentials,
  type CredentialFiles,
} from "@/adapters/credentials";
export { mimeForExt } from "@/server/static";

export interface AppDeps {
  config: ResolvedConfig;
  chat: ChatPort;
  guardrails: GuardrailPort;
  sessions: SessionPort;
  credentialsPresent: boolean;
  lifecycle?: LifecyclePort;
  probeTimeoutMs?: number;
}

function sendJson(c: Context, status: number, value: unknown): Response {
  const text = JSON.stringify(value);
  return c.body(text, status as ContentfulStatusCode, {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(text)),
  });
}

function sendNotFound(c: Context, pathname: string): Response {
  return sendJson(c, 404, {
    code: "NOT_FOUND",
    message: `unknown path ${pathname}`,
    exitCode: 2,
  });
}

function sendSessionNotFound(c: Context, id: string): Response {
  return sendJson(c, 404, {
    code: "NOT_FOUND",
    message: `session not found: ${id}`,
    exitCode: 2,
  });
}

function readJson(
  c: Context,
  key: "prompt" | "title" = "prompt",
): Promise<Record<string, unknown>> {
  return c.req.text().then((text) => parseJsonObject(text, key));
}

async function handleChat(c: Context, deps: AppDeps): Promise<Response> {
  const body = await readJson(c);
  const prepared = buildStatelessChatRequest(deps.config, body);
  const result = await converseGuarded(
    deps.chat,
    prepared.config,
    prepared.request,
  );
  if (result.classification === "blocked") {
    return sendJson(c, 403, {
      code: "GUARDRAIL_BLOCKED",
      message:
        `guardrail ${deps.config.guardrailId} ` +
        `version ${deps.config.guardrailVersion} intervened ` +
        `(stopReason=${result.stopReason})`,
      exitCode: 4,
    });
  }
  return sendJson(c, 200, {
    text: result.text,
    stopReason: result.stopReason,
    classification: result.classification,
  });
}

async function handleStatus(c: Context, deps: AppDeps): Promise<Response> {
  const report = await buildStatusReport({
    config: deps.config,
    guardrails: deps.guardrails,
    credentialsPresent: deps.credentialsPresent,
    probeTimeoutMs: deps.probeTimeoutMs,
  });
  return sendJson(c, 200, report);
}

async function handleResourceCheck(
  c: Context,
  deps: AppDeps,
): Promise<Response> {
  return sendJson(c, 200, await checkResources(deps.guardrails));
}

async function handleTeardownProve(
  c: Context,
  deps: AppDeps,
): Promise<Response> {
  return sendJson(
    c,
    200,
    await runTeardown(deps.config, deps.guardrails, deps.lifecycle),
  );
}

function parseSessionPrompt(body: Record<string, unknown>): string {
  const keys = Object.keys(body);
  const prompt = body["prompt"];
  if (
    keys.length !== 1 ||
    keys[0] !== "prompt" ||
    typeof prompt !== "string" ||
    prompt.trim().length < 1
  ) {
    throw badInput(
      "prompt",
      "prompt must be a non-empty string and the only field",
    );
  }
  return prompt;
}

async function handleCreateSession(
  c: Context,
  deps: AppDeps,
): Promise<Response> {
  const prompt = parseSessionPrompt(await readJson(c));
  const session = await createSessionWithFirstTurn(
    deps.config,
    { chat: deps.chat, sessions: deps.sessions },
    prompt,
  );
  return sendJson(c, 201, { session });
}

async function handleListSessions(
  c: Context,
  deps: AppDeps,
): Promise<Response> {
  const sessions = await deps.sessions.list();
  return sendJson(c, 200, { sessions });
}

async function handleGetSession(
  c: Context,
  id: string,
  deps: AppDeps,
): Promise<Response> {
  if (!validateSessionId(id)) {
    return sendSessionNotFound(c, id);
  }
  const session = await deps.sessions.get(id);
  if (session === null) {
    return sendSessionNotFound(c, id);
  }
  return sendJson(c, 200, { session });
}

async function handleAppendMessage(
  c: Context,
  id: string,
  deps: AppDeps,
): Promise<Response> {
  if (!validateSessionId(id)) {
    return sendSessionNotFound(c, id);
  }
  const prompt = parseSessionPrompt(await readJson(c));
  const updated = await appendSessionTurn(
    deps.config,
    { chat: deps.chat, sessions: deps.sessions },
    id,
    prompt,
  );
  if (updated === null) {
    return sendSessionNotFound(c, id);
  }
  return sendJson(c, 201, { session: updated });
}

async function handleRenameSession(
  c: Context,
  id: string,
  deps: AppDeps,
): Promise<Response> {
  if (!validateSessionId(id)) {
    return sendSessionNotFound(c, id);
  }
  const body = await readJson(c, "title");
  const keys = Object.keys(body);
  const rawTitle = body["title"];
  if (
    keys.length !== 1 ||
    keys[0] !== "title" ||
    typeof rawTitle !== "string"
  ) {
    throw badInput(
      "title",
      "title must be a non-empty string and the only field",
    );
  }
  const renamed = await renameSessionTitle(deps.sessions, id, rawTitle);
  if (renamed === null) {
    return sendSessionNotFound(c, id);
  }
  return sendJson(c, 200, { session: renamed });
}

async function handleDeleteSession(
  c: Context,
  id: string,
  deps: AppDeps,
): Promise<Response> {
  if (!validateSessionId(id)) {
    return sendSessionNotFound(c, id);
  }
  const deleted = await deps.sessions.delete(id);
  if (!deleted) {
    return sendSessionNotFound(c, id);
  }
  return c.body(null, 204);
}

function pathnameOf(c: Context): string {
  return new URL(c.req.url).pathname;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const limit = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => {
      const mapped = errorResponse(
        badInput("prompt", "request body exceeds 1 MiB; send a shorter prompt"),
      );
      return sendJson(c, mapped.status, mapped.body);
    },
  });

  app.post("/api/chat", limit, (c) => handleChat(c, deps));
  app.get("/api/status", (c) => handleStatus(c, deps));
  app.get("/api/resources", (c) => handleResourceCheck(c, deps));
  app.post("/api/teardown-prove", (c) => handleTeardownProve(c, deps));
  app.post("/api/sessions", limit, (c) => handleCreateSession(c, deps));
  app.get("/api/sessions", (c) => handleListSessions(c, deps));
  app.get("/api/sessions/:id", (c) =>
    handleGetSession(c, c.req.param("id"), deps),
  );
  app.patch("/api/sessions/:id", limit, (c) =>
    handleRenameSession(c, c.req.param("id"), deps),
  );
  app.delete("/api/sessions/:id", (c) =>
    handleDeleteSession(c, c.req.param("id"), deps),
  );
  app.post("/api/sessions/:id/messages", limit, (c) =>
    handleAppendMessage(c, c.req.param("id"), deps),
  );

  const methodNotAllowed = (c: Context): Response => {
    const pathname = pathnameOf(c);
    return sendJson(c, 405, {
      code: "BAD_INPUT",
      message: `method ${c.req.method} not allowed for ${pathname}`,
      exitCode: 2,
    });
  };
  for (const path of [
    "/api/chat",
    "/api/status",
    "/api/resources",
    "/api/teardown-prove",
    "/api/sessions",
    "/api/sessions/:id",
    "/api/sessions/:id/messages",
  ]) {
    app.all(path, methodNotAllowed);
  }
  app.all("/api/*", (c) => sendNotFound(c, pathnameOf(c)));

  app.get("*", (c) =>
    serveStatic(pathnameOf(c), deps.config.webDistDir, {
      sendNotFound: () => sendNotFound(c, pathnameOf(c)),
      staticAssetUnavailable: (file) =>
        sendJson(c, 502, {
          code: "DEPENDENCY_ERROR",
          message: `static asset unavailable: ${file}`,
          exitCode: 3,
        }),
    }),
  );

  app.notFound((c) => sendNotFound(c, pathnameOf(c)));
  app.onError((error, c) => {
    const mapped = errorResponse(error);
    return sendJson(c, mapped.status, mapped.body);
  });
  return app;
}

export function createHandler(deps: AppDeps): (req: never, res: never) => void {
  return getRequestListener(createApp(deps).fetch) as (
    req: never,
    res: never,
  ) => void;
}
