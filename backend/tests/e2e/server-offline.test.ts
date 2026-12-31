// E2E offline for the web UI server through the real composition root
// (src/server/index.ts as a subprocess on a free loopback port). Zero AWS
// calls: every server here runs with AWS credentials stripped (AWS_* env
// removed, shared config/credentials files pointed at nonexistent paths,
// instance metadata disabled), so the SDK fails credential resolution
// locally before any request is signed. Covers UC5 cap rejections before
// spend, UC6 offline mode and malformed requests, the UC1/UC4 negatives
// (dependency failure, backend unreachable), routing (404/405), static
// assets, and startup refusals (HOST, PORT, occupied port). Asserts status,
// codes, keys and booleans only.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  call,
  freePort,
  occupyPort,
  ROOT,
  spawnServer,
  startServer,
  stopServer,
  type ServerChild,
} from "./server-harness.ts";

const SCRATCH = mkdtempSync(join(tmpdir(), "server-offline-e2e-"));
const NO_PUBLIC_CWD = join(SCRATCH, "cwd-without-public");
mkdirSync(NO_PUBLIC_CWD);
writeFileSync(join(NO_PUBLIC_CWD, ".env"), "HOST=127.0.0.1\n");
const DIST_DIR = join(SCRATCH, "web-dist");
mkdirSync(join(DIST_DIR, "assets"), { recursive: true });
writeFileSync(
  join(DIST_DIR, "index.html"),
  "<!doctype html><title>Experiment Chat</title>",
);
writeFileSync(join(DIST_DIR, "styles.css"), "body { color: white; }");
writeFileSync(join(DIST_DIR, "app.js"), "fetch('/api/chat');");
writeFileSync(join(DIST_DIR, "assets", "app.js"), "fetch('/api/chat');");

after(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

function offlineEnv(
  port: number,
  overrides: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (
      key.startsWith("AWS_") ||
      key === "HOST" ||
      key === "PORT" ||
      key === "ALLOW_NON_LOOPBACK"
    ) {
      continue;
    }
    env[key] = value;
  }
  return {
    ...env,
    AWS_CONFIG_FILE: join(SCRATCH, "missing-aws-config"),
    AWS_SHARED_CREDENTIALS_FILE: join(SCRATCH, "missing-aws-credentials"),
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_REGION: "us-east-1",
    BEDROCK_MODEL_ID: "amazon.nova-micro-v1:0",
    GUARDRAIL_ID: "95xday5c95ho",
    GUARDRAIL_VERSION: "1",
    MAX_TURNS: "3",
    MAX_TOKENS: "512",
    HOST: "127.0.0.1",
    PORT: String(port),
    ALLOW_NON_LOOPBACK: "",
    SESSION_DB_PATH: join(SCRATCH, "db", `sessions-${port}.db`),
    WEB_DIST_DIR: DIST_DIR,
    ...overrides,
  };
}

function body(text: string): Record<string, unknown> {
  return JSON.parse(text) as Record<string, unknown>;
}

async function withServer(
  overrides: NodeJS.ProcessEnv,
  run: (server: ServerChild) => Promise<void>,
  cwd: string = ROOT,
): Promise<void> {
  const server = await startServer(
    offlineEnv(await freePort(), overrides),
    cwd,
  );
  try {
    await run(server);
  } finally {
    assert.equal(await stopServer(server), 0);
  }
}

async function exitCodeOf(env: NodeJS.ProcessEnv): Promise<{
  code: number;
  stderr: string;
}> {
  const server = spawnServer(env);
  const code = await server.exited;
  return { code, stderr: server.stderr() };
}

let shared: ServerChild | undefined;

async function sharedServer(): Promise<ServerChild> {
  if (shared === undefined) {
    shared = await startServer(offlineEnv(await freePort()));
  }
  return shared;
}

after(async () => {
  if (shared !== undefined) {
    await stopServer(shared);
  }
});

test("UC6 e2e: no credentials, status reports credentialsPresent false", async () => {
  const server = await sharedServer();
  const res = await call(server.port, "GET", "/api/status");
  assert.equal(res.status, 200);
  const status = body(res.text);
  assert.equal(status["credentialsPresent"], false);
  assert.equal(status["guardrailLive"], false);
  assert.equal(status["guardrailId"], "95xday5c95ho");
  assert.equal(status["guardrailVersion"], "1");
  assert.equal(status["region"], "us-east-1");
});

test("UC6 e2e: a named profile counts as credentials present; probe fails offline", async () => {
  await withServer(
    { AWS_PROFILE: "e2e-offline-missing-profile" },
    async (s) => {
      const status = body((await call(s.port, "GET", "/api/status")).text);
      assert.equal(status["credentialsPresent"], true);
      assert.equal(status["guardrailLive"], false);
    },
  );
});

test("UC5 e2e: over-token prompt is rejected 400 naming MAX_TOKENS before spend", async () => {
  const server = await sharedServer();
  const res = await call(
    server.port,
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "x".repeat(4 * 512 + 1) }),
  );
  assert.equal(res.status, 400);
  const error = body(res.text);
  assert.equal(error["code"], "BAD_INPUT");
  assert.equal(error["key"], "MAX_TOKENS");
  assert.equal(error["exitCode"], 2);
});

test("UC5 e2e: maxTokens above the server cap is rejected 400 naming MAX_TOKENS", async () => {
  const server = await sharedServer();
  const res = await call(
    server.port,
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "Hello", caps: { maxTokens: 513 } }),
  );
  assert.equal(res.status, 400);
  const error = body(res.text);
  assert.equal(error["key"], "MAX_TOKENS");
  assert.equal(error["exitCode"], 2);
  assert.ok(String(error["message"]).includes("exceeds server cap of 512"));
});

test("UC5 e2e: 4 turns over MAX_TURNS=3 is rejected 400 naming MAX_TURNS", async () => {
  const server = await sharedServer();
  const res = await call(
    server.port,
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "Hello", caps: { turns: 4 } }),
  );
  assert.equal(res.status, 400);
  const error = body(res.text);
  assert.equal(error["key"], "MAX_TURNS");
  assert.equal(error["exitCode"], 2);
});

test("UC6 e2e: malformed JSON body is rejected 400 naming prompt", async () => {
  const server = await sharedServer();
  const res = await call(server.port, "POST", "/api/chat", "{not json");
  assert.equal(res.status, 400);
  const error = body(res.text);
  assert.equal(error["code"], "BAD_INPUT");
  assert.equal(error["key"], "prompt");
  assert.equal(error["exitCode"], 2);
});

test("UC6 e2e: empty prompt is rejected 400 naming prompt", async () => {
  const server = await sharedServer();
  const res = await call(
    server.port,
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "" }),
  );
  assert.equal(res.status, 400);
  const error = body(res.text);
  assert.equal(error["key"], "prompt");
  assert.ok(String(error["message"]).includes("non-empty string"));
});

test("UC1 negative e2e: valid turn without credentials fails 502 exit 3, no secrets", async () => {
  const server = await sharedServer();
  const res = await call(
    server.port,
    "POST",
    "/api/chat",
    JSON.stringify({ prompt: "Hello", caps: { turns: 1, maxTokens: 64 } }),
  );
  assert.equal(res.status, 502);
  const error = body(res.text);
  assert.equal(error["code"], "DEPENDENCY_ERROR");
  assert.equal(error["exitCode"], 3);
  assert.ok(String(error["message"]).includes("bedrock:Converse"));
  assert.ok(!/AKIA|ASIA|aws_secret/i.test(res.text));
});

test("UC4 negative e2e: teardown-prove without credentials fails 502 exit 3", async () => {
  const server = await sharedServer();
  const res = await call(server.port, "POST", "/api/teardown-prove");
  assert.equal(res.status, 502);
  const error = body(res.text);
  assert.equal(error["code"], "DEPENDENCY_ERROR");
  assert.equal(error["exitCode"], 3);
});

test("routing e2e: unknown path is 404 NOT_FOUND naming the path", async () => {
  const server = await sharedServer();
  const res = await call(server.port, "GET", "/api/unknown");
  assert.equal(res.status, 404);
  const error = body(res.text);
  assert.equal(error["code"], "NOT_FOUND");
  assert.equal(error["exitCode"], 2);
  assert.ok(String(error["message"]).includes("/api/unknown"));
});

test("routing e2e: wrong method on each API path is 405", async () => {
  const server = await sharedServer();
  for (const [method, path] of [
    ["GET", "/api/chat"],
    ["POST", "/api/status"],
    ["DELETE", "/api/teardown-prove"],
  ] as const) {
    const res = await call(server.port, method, path);
    assert.equal(res.status, 405, `${method} ${path}`);
    const error = body(res.text);
    assert.equal(error["code"], "BAD_INPUT");
    assert.ok(String(error["message"]).includes(`method ${method}`));
  }
});

test("static e2e: the screen, styles and script are served with their types", async () => {
  const server = await sharedServer();
  for (const [path, type, marker] of [
    ["/", "text/html; charset=utf-8", "<!doctype html>"],
    ["/index.html", "text/html; charset=utf-8", "<!doctype html>"],
    ["/styles.css", "text/css; charset=utf-8", ""],
    ["/app.js", "text/javascript; charset=utf-8", ""],
  ] as const) {
    const res = await call(server.port, "GET", path);
    assert.equal(res.status, 200, path);
    assert.equal(res.type, type, path);
    assert.ok(res.text.length > 0, path);
    assert.ok(res.text.startsWith(marker), path);
  }
});

test("static negative e2e: missing public dir yields 502 static asset unavailable", async () => {
  await withServer(
    { WEB_DIST_DIR: "../frontend/dist" },
    async (s) => {
      const res = await call(s.port, "GET", "/");
      assert.equal(res.status, 502);
      const error = body(res.text);
      assert.equal(error["code"], "DEPENDENCY_ERROR");
      assert.ok(String(error["message"]).includes("index.html"));
    },
    NO_PUBLIC_CWD,
  );
});

test("UC1 negative e2e: a stopped backend is unreachable", async () => {
  const port = await freePort();
  const server = await startServer(offlineEnv(port));
  assert.equal(await stopServer(server), 0);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/status`));
});

test("startup e2e: non-loopback HOST without ALLOW_NON_LOOPBACK exits 2 naming HOST", async () => {
  const out = await exitCodeOf(
    offlineEnv(await freePort(), { HOST: "203.0.113.9" }),
  );
  assert.equal(out.code, 2);
  assert.ok(out.stderr.includes("HOST"));
  assert.ok(out.stderr.includes("ALLOW_NON_LOOPBACK"));
});

test("startup e2e: bad PORT values exit 2 naming PORT", async () => {
  for (const port of ["0", "65536", "abc"]) {
    const out = await exitCodeOf(offlineEnv(0, { PORT: port }));
    assert.equal(out.code, 2, port);
    assert.ok(out.stderr.includes("PORT"), port);
  }
});

test("startup e2e: an occupied port exits 1", async () => {
  const port = await freePort();
  const release = await occupyPort(port);
  try {
    const out = await exitCodeOf(offlineEnv(port));
    assert.equal(out.code, 1);
    assert.ok(out.stderr.includes("EADDRINUSE"));
  } finally {
    await release();
  }
});
