// Composition root for the local-only web UI server: loads ResolvedConfig
// once, wires the existing outbound adapters behind the ports, and serves
// the HTTP routes. Owns no policy; every rule lives in core. Credentials
// and .env values never leave the process; the browser talks HTTP only.

import type { Server } from "node:http";
import { createAdaptorServer } from "@hono/node-server";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { createBedrockChatAdapter } from "@/adapters/bedrock_chat";
import { createBedrockGuardrailAdapter } from "@/adapters/bedrock_guardrail";
import {
  createLifecycleAdapter,
  realLifecycleDeps,
} from "@/adapters/lifecycle";
import { EnvConfigAdapter } from "@/adapters/env_config";
import { SqliteSessionAdapter } from "@/adapters/sqlite_sessions";
import { CliError, type LifecyclePort } from "@/core/ports";
import { createApp, hasAwsCredentials } from "@/server/app";
import { resolveTransport } from "@/server/transport";

export interface ServerHandles {
  server: Server;
  host: string;
  port: number;
}

export interface StartOptions {
  lifecycle?: LifecyclePort;
}

export function resolvePort(address: unknown, fallback: number): number {
  return typeof address === "object" && address !== null
    ? (address as { port: number }).port
    : fallback;
}

export function startupMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function persistGuardrailId(id: string): void {
  const file = resolve(process.cwd(), ".env");
  try {
    const text = readFileSync(file, "utf8");
    const next = /^GUARDRAIL_ID=.*$/m.test(text)
      ? text.replace(/^GUARDRAIL_ID=.*$/m, `GUARDRAIL_ID=${id}`)
      : `${text.trimEnd()}\nGUARDRAIL_ID=${id}\n`;
    writeFileSync(file, next);
  } catch {
    // Local runs without a dotenv file still work with the in-memory id.
  }
}

export async function start(
  options: StartOptions = {},
): Promise<ServerHandles> {
  const transport = resolveTransport();
  const config = new EnvConfigAdapter().load();
  const lifecycle =
    options.lifecycle ??
    createLifecycleAdapter(realLifecycleDeps(config.awsRegion));
  try {
    const ensured = await lifecycle.ensure(config);
    config.guardrailId = ensured.guardrailId;
    if (ensured.createdGuardrail) {
      persistGuardrailId(ensured.guardrailId);
    }
  } catch (error) {
    console.error(`warning: auto-provision failed: ${startupMessage(error)}`);
  }
  const app = createApp({
    config,
    chat: createBedrockChatAdapter(),
    guardrails: createBedrockGuardrailAdapter({ region: config.awsRegion }),
    sessions: new SqliteSessionAdapter(config.sessionDbPath),
    lifecycle,
    credentialsPresent: hasAwsCredentials(process.env),
  });
  const server = createAdaptorServer({ fetch: app.fetch }) as Server;
  await new Promise<void>((resolve, reject) => {
    server.once("error", (error: Error) => {
      reject(error);
    });
    server.listen(transport.port, transport.host, () => {
      server.removeAllListeners("error");
      server.on("error", (error: Error) => {
        console.error(error.message);
      });
      resolve();
    });
  });
  const address = server.address();
  const port = resolvePort(address, transport.port);
  console.log(`listening on http://${transport.host}:${port}`);
  return { server, host: transport.host, port };
}

export async function main(options: StartOptions = {}): Promise<number> {
  try {
    await start(options);
    return 0;
  } catch (error) {
    if (error instanceof CliError) {
      console.error(error.message);
      return error.exitCode;
    }
    console.error(startupMessage(error));
    return 1;
  }
}

if (process.argv.slice(1).some((arg) => arg.endsWith("server/index.ts"))) {
  void main().then((code) => {
    if (code !== 0) {
      process.exit(code);
    }
  });
}
