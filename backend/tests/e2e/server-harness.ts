// Shared e2e harness for the web UI server: spawns the real composition root
// `node --import ./tests/ts-loader.mjs src/server/index.ts` on a free
// loopback port, waits for GET /api/status, and stops the child with
// SIGTERM (the signal-exit preload turns that into a clean exit so the
// child coverage profile is written). Every child has a hard SIGKILL after
// 60 s, so no server process outlives its test.
import { spawn, type ChildProcess } from "node:child_process";
import * as net from "node:net";
import { join } from "node:path";

export const ROOT = process.cwd();
const LOADER = join(ROOT, "tests", "ts-loader.mjs");
const SIGNAL_EXIT = join(ROOT, "tests", "e2e", "server-signal-exit.mjs");
const ENTRY = join(ROOT, "src", "server", "index.ts");
const HARD_KILL_MS = 60000;

export interface ServerChild {
  child: ChildProcess;
  port: number;
  exited: Promise<number>;
  stderr: () => string;
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as net.AddressInfo).port;
      probe.close(() => {
        resolve(port);
      });
    });
  });
}

export function occupyPort(port: number): Promise<() => Promise<void>> {
  return new Promise((resolve, reject) => {
    const blocker = net.createServer();
    blocker.once("error", reject);
    blocker.listen(port, "127.0.0.1", () => {
      resolve(
        () =>
          new Promise<void>((done) => {
            blocker.close(() => {
              done();
            });
          }),
      );
    });
  });
}

export function spawnServer(
  env: NodeJS.ProcessEnv,
  cwd: string = ROOT,
): ServerChild {
  const child = spawn(
    process.execPath,
    ["--import", LOADER, "--import", SIGNAL_EXIT, ENTRY],
    { cwd, env, stdio: ["ignore", "ignore", "pipe"] },
  );
  let stderrText = "";
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    stderrText += chunk;
  });
  const hardKill = setTimeout(() => {
    child.kill("SIGKILL");
  }, HARD_KILL_MS);
  const exited = new Promise<number>((resolve) => {
    child.once("exit", (code) => {
      clearTimeout(hardKill);
      resolve(code ?? 1);
    });
  });
  return {
    child,
    port: Number(env["PORT"]),
    exited,
    stderr: () => stderrText,
  };
}

export async function waitUp(server: ServerChild): Promise<void> {
  const deadline = Date.now() + HARD_KILL_MS;
  let exitCode: number | null = null;
  void server.exited.then((code) => {
    exitCode = code;
  });
  while (Date.now() < deadline) {
    if (exitCode !== null) {
      throw new Error(`server exited ${exitCode} before serving`);
    }
    try {
      const res = await fetch(`http://127.0.0.1:${server.port}/api/status`);
      await res.arrayBuffer();
      if (res.status === 200) {
        return;
      }
    } catch {
      // Not listening yet; poll again.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("server never came up");
}

export async function stopServer(server: ServerChild): Promise<number> {
  if (server.child.exitCode === null && server.child.signalCode === null) {
    server.child.kill("SIGTERM");
  }
  return server.exited;
}

export async function startServer(
  env: NodeJS.ProcessEnv,
  cwd: string = ROOT,
): Promise<ServerChild> {
  const server = spawnServer(env, cwd);
  try {
    await waitUp(server);
  } catch (error) {
    await stopServer(server);
    throw error;
  }
  return server;
}

export async function call(
  port: number,
  method: string,
  path: string,
  body?: string,
): Promise<{ status: number; type: string; text: string }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { body, headers: { "content-type": "application/json" } }),
  });
  return {
    status: res.status,
    type: res.headers.get("content-type") ?? "",
    text: await res.text(),
  };
}
