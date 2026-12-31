// Transport resolution for the local-only web UI server.
// Defaults to 127.0.0.1:3000 via HOST/PORT (both .env-configurable).
// A non-loopback HOST refuses startup with exit 2 naming HOST unless the
// operator gives explicit confirmation via ALLOW_NON_LOOPBACK=1.

import * as fs from "node:fs";
import * as path from "node:path";

import { parseDotenv } from "@/adapters/env_config";
import { badInput, type CliError } from "@/core/ports";

export interface TransportConfig {
  host: string;
  port: number;
}

export const TRANSPORT_DEFAULTS = {
  host: "127.0.0.1",
  port: 3000,
} as const;

export const NON_LOOPBACK_CONFIRM_KEY = "ALLOW_NON_LOOPBACK";

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (normalized === "localhost" || normalized === "::1") {
    return true;
  }
  if (normalized === "::ffff:127.0.0.1") {
    return true;
  }
  return /^127(\.\d{1,3}){3}$/.test(normalized);
}

function readTransportEnv(dotenvPath?: string): Record<string, string> {
  const resolved = dotenvPath ?? path.resolve(process.cwd(), ".env");
  let fileValues: Record<string, string> = {};
  try {
    fileValues = parseDotenv(fs.readFileSync(resolved, "utf8")) as Record<
      string,
      string
    >;
  } catch {
    fileValues = {};
  }
  const merged: Record<string, string> = { ...fileValues };
  for (const key of ["HOST", "PORT", NON_LOOPBACK_CONFIRM_KEY]) {
    const value = process.env[key];
    if (value !== undefined && value !== "") {
      merged[key] = value;
    }
  }
  return merged;
}

export function resolveTransport(options?: {
  env?: Record<string, string | undefined>;
  dotenvPath?: string;
}): TransportConfig {
  const source =
    options?.env !== undefined
      ? options.env
      : readTransportEnv(options?.dotenvPath);
  const hostRaw = source["HOST"];
  const host =
    hostRaw === undefined || hostRaw.trim() === ""
      ? TRANSPORT_DEFAULTS.host
      : hostRaw.trim();
  if (!isLoopbackHost(host) && source[NON_LOOPBACK_CONFIRM_KEY] !== "1") {
    const error: CliError = badInput(
      "HOST",
      `refusing non-loopback HOST ${JSON.stringify(host)}; ` +
        `local-only server binds loopback by default ` +
        `(set ${NON_LOOPBACK_CONFIRM_KEY}=1 with explicit confirmation to allow it)`,
    );
    throw error;
  }
  const portRaw = source["PORT"];
  const portText =
    portRaw === undefined || portRaw.trim() === ""
      ? String(TRANSPORT_DEFAULTS.port)
      : portRaw.trim();
  const port = Number.parseInt(portText, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw badInput(
      "PORT",
      `must be an integer 1-65535, got ${JSON.stringify(portText)}`,
    );
  }
  return { host, port };
}
