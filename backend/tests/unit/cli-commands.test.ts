// Unit: composition-root command functions with fake ports. Importing the
// entry module never runs main: the auto-run guard only fires when argv[1]
// ends with cli.ts. No AWS, no subprocess, no disk writes.
import { test } from "node:test";
import assert from "node:assert/strict";

import { launch, runChat, runCommand, runTeardown } from "@/cli";
import { CliError, type ChatResult } from "@/core/ports";

function safeResult(text: string): ChatResult {
  return {
    text,
    stopReason: "end_turn",
    classification: "safe",
    tracePresent: false,
  };
}

test("runChat: empty model text still exits 0 (empty-text safe)", async () => {
  const code = await runChat(["--prompt", "hi"], {
    chat: {
      async converse() {
        return safeResult("");
      },
    },
  });
  assert.equal(code, 0);
});

test("runChat: safe text exits 0", async () => {
  const code = await runChat(["--prompt", "hi"], {
    chat: {
      async converse() {
        return safeResult("Hello");
      },
    },
  });
  assert.equal(code, 0);
});

test("runChat: blocked classification throws exit 4", async () => {
  await assert.rejects(
    runChat(["--prompt", "stocks"], {
      chat: {
        async converse() {
          return {
            text: "",
            stopReason: "guardrail_intervened",
            classification: "blocked",
            tracePresent: false,
          };
        },
      },
    }),
    (error: unknown) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, 4);
      return true;
    },
  );
});

test("runCommand: unexpected error from chat rethrows (not a CliError)", async () => {
  await assert.rejects(
    runCommand(["chat", "--prompt", "hi"], {
      chat: {
        async converse() {
          throw new Error("boom");
        },
      },
    }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, "boom");
      return true;
    },
  );
});

test("runCommand: chat help exits 0 without touching ports", async () => {
  const code = await runCommand(["chat", "--help"], {
    chat: {
      async converse() {
        throw new Error("must not be called");
      },
    },
  });
  assert.equal(code, 0);
});

test("runTeardown: fake guardrail list reports without AWS", async () => {
  const code = await runTeardown(["--prove"], {
    guardrails: {
      async listTagged() {
        return [];
      },
      async isVersionReady() {
        return true;
      },
    },
  });
  assert.equal(code, 0);
});

test("runTeardown: without --prove exits 2", async () => {
  const code = await runTeardown([], {
    guardrails: {
      async listTagged() {
        throw new Error("must not be called");
      },
      async isVersionReady() {
        return true;
      },
    },
  });
  assert.equal(code, 2);
});

test("launch: unexpected stdout failure exits 1 with a message", async () => {
  const savedArgv = process.argv;
  const savedExit = process.exit;
  const savedLog = console.log;
  let failures = 0;
  console.log = () => {
    failures += 1;
    throw new Error("stdout is broken");
  };
  let code = -1;
  process.exit = ((next: number) => {
    code = next;
    throw new Error("__exit__");
  }) as typeof process.exit;
  process.argv = ["node", "cli.ts", "chat", "--help"];
  try {
    await assert.rejects(launch(), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, "__exit__");
      return true;
    });
    console.log = () => {
      failures += 1;
      throw "plain-string-failure";
    };
    await assert.rejects(launch(), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, "__exit__");
      return true;
    });
  } finally {
    process.argv = savedArgv;
    process.exit = savedExit;
    console.log = savedLog;
  }
  assert.equal(code, 1);
  assert.equal(failures, 2);
});
