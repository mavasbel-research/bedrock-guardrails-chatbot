// EnvConfigAdapter: reads `.env` and the model-allowlist snapshot, then
// delegates pure validation to core. Never prints secrets; failures name the
// exact key via load_config (exit 2).

import * as fs from "node:fs";
import * as path from "node:path";

import { load_config, type EnvRecord } from "@/core/config";
import type { ConfigPort, ModelAllowlist, ResolvedConfig } from "@/core/ports";

function defaultDotenvPath(): string {
  return path.resolve(process.cwd(), ".env");
}

function defaultAllowlistPaths(): string[] {
  return [
    path.resolve(process.cwd(), "config", "model-allowlist.json"),
    path.resolve(__dirname, "..", "..", "config", "model-allowlist.json"),
  ];
}

export function parseDotenv(text: string): EnvRecord {
  const values: EnvRecord = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (key !== "") {
      values[key] = value;
    }
  }
  return values;
}

function readAllowlist(allowlistPaths: string[]): {
  allowlist: ModelAllowlist;
  source: string;
} {
  for (const candidate of allowlistPaths) {
    let raw: string;
    try {
      raw = fs.readFileSync(candidate, "utf8");
    } catch {
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as {
        defaultModel?: unknown;
        textModels?: unknown;
        models?: unknown;
      };
      const textModels = Array.isArray(parsed.textModels)
        ? parsed.textModels.filter(
            (entry): entry is string => typeof entry === "string",
          )
        : Array.isArray(parsed.models)
          ? parsed.models.filter(
              (entry): entry is string => typeof entry === "string",
            )
          : [];
      const defaultModel =
        typeof parsed.defaultModel === "string" ? parsed.defaultModel : "";
      return { allowlist: { defaultModel, textModels }, source: candidate };
    } catch {
      continue;
    }
  }
  return {
    allowlist: { defaultModel: "", textModels: [] },
    source: allowlistPaths[0] ?? "config/model-allowlist.json",
  };
}

export interface EnvConfigOptions {
  env?: NodeJS.ProcessEnv;
  dotenvPath?: string;
  allowlistPaths?: string[];
  warn?: (message: string) => void;
}

export class EnvConfigAdapter implements ConfigPort {
  private readonly options: EnvConfigOptions;

  constructor(options: EnvConfigOptions = {}) {
    this.options = options;
  }

  load(): ResolvedConfig {
    const dotenvPath = this.options.dotenvPath ?? defaultDotenvPath();
    let fileValues: EnvRecord = {};
    let found = false;
    try {
      fileValues = parseDotenv(fs.readFileSync(dotenvPath, "utf8"));
      found = true;
    } catch {
      found = false;
    }
    if (!found) {
      (this.options.warn ?? console.warn)(
        `warning: no .env file at ${dotenvPath}; using defaults`,
      );
    }
    const processEnv = this.options.env ?? process.env;
    const merged: EnvRecord = { ...fileValues };
    for (const [key, value] of Object.entries(processEnv)) {
      if (value !== undefined && value !== "") {
        merged[key] = value;
      }
    }
    const { allowlist, source } = readAllowlist(
      this.options.allowlistPaths ?? defaultAllowlistPaths(),
    );
    return load_config(merged, allowlist, source);
  }
}
