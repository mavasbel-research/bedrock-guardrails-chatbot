// HTTP error mapping: CliError exit codes mirror the CLI as HTTP statuses.
// Exit 2 -> 400 naming the key, exit 4 -> 403 naming the guardrail,
// exit 3 -> 502 naming the ARN or action. Bodies carry keys/ARNs/actions
// only; secret values are never serialized.

import { CliError } from "@/core/ports";

export interface ApiErrorBody {
  code: string;
  message: string;
  exitCode: 2 | 3 | 4;
  key?: string;
}

export function errorResponse(error: unknown): {
  status: number;
  body: ApiErrorBody;
} {
  if (error instanceof CliError) {
    const keyPart = error.key !== undefined ? { key: error.key } : {};
    if (error.exitCode === 2) {
      return {
        status: 400,
        body: {
          code: "BAD_INPUT",
          message: error.message,
          exitCode: 2,
          ...keyPart,
        },
      };
    }
    if (error.exitCode === 4) {
      return {
        status: 403,
        body: {
          code: "GUARDRAIL_BLOCKED",
          message: error.message,
          exitCode: 4,
          ...keyPart,
        },
      };
    }
    return {
      status: 502,
      body: {
        code: "DEPENDENCY_ERROR",
        message: error.message,
        exitCode: 3,
        ...keyPart,
      },
    };
  }
  const detail = error instanceof Error ? error.message : String(error);
  return {
    status: 502,
    body: {
      code: "DEPENDENCY_ERROR",
      message: `backend dependency failed: ${detail}`,
      exitCode: 3,
    },
  };
}
