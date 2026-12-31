// Unit: the composition root start()/main() (server/index.ts) and the
// transport .env merge (server/transport.ts, over a temporary .env
// fixture) in process. No socket is ever
// bound: http.Server.prototype.listen is replaced by a fake that either
// calls the listen callback or emits a listen error. No network, no AWS
// (adapters are constructed lazily and never used).
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";

import { main, start } from "@/server/index";
import { resolveTransport } from "@/server/transport";
import { fakeLifecycle } from "../fake-lifecycle.ts";

const KEYS = ["HOST", "PORT", "ALLOW_NON_LOOPBACK"] as const;

function setEnv(
  t: TestContext,
  values: Partial<Record<(typeof KEYS)[number], string>>,
): void {
  const saved = KEYS.map((key) => [key, process.env[key]] as const);
  for (const key of KEYS) {
    const value = values[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });
}

function fakeListen(t: TestContext, failure?: Error): unknown[][] {
  const seen: unknown[][] = [];
  t.mock.method(
    Server.prototype,
    "listen",
    function (this: Server, ...args: unknown[]) {
      seen.push(args.slice(0, 2));
      const callback = args[2] as () => void;
      process.nextTick(() => {
        if (failure === undefined) {
          callback();
        } else {
          this.emit("error", failure);
        }
      });
      return this;
    },
  );
  return seen;
}

function captureConsole(t: TestContext): { out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  t.mock.method(console, "log", (...args: unknown[]) => {
    out.push(args.map(String).join(" "));
  });
  t.mock.method(console, "error", (...args: unknown[]) => {
    err.push(args.map(String).join(" "));
  });
  t.mock.method(console, "warn", () => undefined);
  return { out, err };
}

test("start binds the resolved loopback transport and logs the URL", async (t) => {
  setEnv(t, { HOST: "127.0.0.1", PORT: "4321" });
  const seen = fakeListen(t);
  const logs = captureConsole(t);
  const handles = await start({ lifecycle: fakeLifecycle() });
  assert.deepEqual(seen, [[4321, "127.0.0.1"]]);
  assert.equal(handles.host, "127.0.0.1");
  assert.equal(handles.port, 4321);
  assert.deepEqual(logs.out, ["listening on http://127.0.0.1:4321"]);
  handles.server.emit("error", new Error("post-listen-error"));
  assert.deepEqual(logs.err, ["post-listen-error"]);
});

test("main returns 0 after a successful listen", async (t) => {
  setEnv(t, {});
  const seen = fakeListen(t);
  captureConsole(t);
  assert.equal(await main({ lifecycle: fakeLifecycle() }), 0);
  assert.deepEqual(seen, [[3000, "127.0.0.1"]]);
});

test("main returns 2 naming HOST for a non-loopback HOST", async (t) => {
  setEnv(t, { HOST: "203.0.113.9" });
  const seen = fakeListen(t);
  const logs = captureConsole(t);
  assert.equal(await main({ lifecycle: fakeLifecycle() }), 2);
  assert.equal(seen.length, 0);
  assert.match(logs.err[0] ?? "", /^HOST: refusing non-loopback HOST/);
});

test("main returns 1 and prints the message when listen fails", async (t) => {
  setEnv(t, { PORT: "4322" });
  fakeListen(t, new Error("listen EADDRINUSE"));
  const logs = captureConsole(t);
  assert.equal(await main({ lifecycle: fakeLifecycle() }), 1);
  assert.deepEqual(logs.err, ["listen EADDRINUSE"]);
});

function dotenvFixture(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "transport-unit-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const file = join(dir, ".env");
  writeFileSync(file, "HOST=localhost\nPORT=4777\n");
  return file;
}

test("transport reads HOST and PORT from the .env file", (t) => {
  setEnv(t, {});
  assert.deepEqual(resolveTransport({ dotenvPath: dotenvFixture(t) }), {
    host: "localhost",
    port: 4777,
  });
});

test("transport lets non-empty process env override the .env file", (t) => {
  setEnv(t, { PORT: "4555", HOST: "" });
  assert.deepEqual(resolveTransport({ dotenvPath: dotenvFixture(t) }), {
    host: "localhost",
    port: 4555,
  });
});

test("transport falls back to process env and defaults without a .env file", (t) => {
  setEnv(t, { HOST: "127.0.0.2" });
  assert.deepEqual(
    resolveTransport({ dotenvPath: join(tmpdir(), "missing-transport.env") }),
    { host: "127.0.0.2", port: 3000 },
  );
});

test("start persists a newly created guardrail id: append, replace, and tolerate unreadable .env", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "start-persist-"));
  const original = process.cwd();
  t.after(() => {
    process.chdir(original);
    rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  setEnv(t, { HOST: "127.0.0.1", PORT: "4323" });
  fakeListen(t);
  captureConsole(t);
  const created = {
    ensure: async () => ({
      guardrailId: "new-guardrail-id",
      createdGuardrail: true,
      createdBudget: false,
    }),
    destroy: async () => ({
      taggedGuardrails: [],
      deletedGuardrails: 0,
      deletedBudget: false,
    }),
  };
  writeFileSync(join(dir, ".env"), "PORT=1\n");
  await start({ lifecycle: created });
  const appended = readFileSync(join(dir, ".env"), "utf8");
  assert.ok(appended.includes("GUARDRAIL_ID=new-guardrail-id"));
  writeFileSync(join(dir, ".env"), "GUARDRAIL_ID=old\nPORT=1\n");
  await start({ lifecycle: created });
  const replaced = readFileSync(join(dir, ".env"), "utf8");
  assert.ok(replaced.includes("GUARDRAIL_ID=new-guardrail-id"));
  rmSync(join(dir, ".env"));
  mkdirSync(join(dir, ".env"));
  await start({ lifecycle: created });
});
