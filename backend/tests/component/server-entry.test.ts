import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as net from "node:net";
import { test } from "node:test";

const ROOT = process.cwd();
const ENTRY = "src/server/index.ts";
const LOADER = "./tests/ts-loader.mjs";

function freePort(): Promise<{ blocker: net.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const blocker = net.createServer();
    blocker.once("error", reject);
    blocker.listen(0, "127.0.0.1", () => {
      const address = blocker.address();
      if (typeof address === "object" && address !== null) {
        resolve({ blocker, port: (address as net.AddressInfo).port });
      } else {
        reject(new Error("no object address"));
      }
    });
  });
}

async function waitUp(
  port: number,
  child: ReturnType<typeof spawn>,
): Promise<void> {
  const deadline = Date.now() + 60000;
  let exited: number | null = null;
  child.once("exit", (code) => {
    exited = code ?? 1;
  });
  while (Date.now() < deadline) {
    if (exited !== null) {
      throw new Error(`child exited ${exited} before serving`);
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/status`);
      if (res.ok) {
        await res.arrayBuffer();
        return;
      }
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("server never came up");
}

test("entry guard rejects an occupied port (child exits 1)", async () => {
  const { blocker, port } = await freePort();
  try {
    const child = spawn(process.execPath, ["--import", LOADER, ENTRY], {
      cwd: ROOT,
      env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
      stdio: "ignore",
    });
    const code = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("child never exited"));
      }, 60000);
      child.once("exit", (status) => {
        clearTimeout(timer);
        resolve(status ?? 1);
      });
      child.once("error", (error: Error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    assert.equal(code, 1);
  } finally {
    blocker.close();
  }
});

test("entry guard serves on a free port (child killed after first 200)", async () => {
  const { blocker, port } = await freePort();
  await new Promise<void>((resolve) => blocker.close(() => resolve()));
  const child = spawn(process.execPath, ["--import", LOADER, ENTRY], {
    cwd: ROOT,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
    stdio: "ignore",
  });
  try {
    await waitUp(port, child);
  } finally {
    child.kill("SIGKILL");
  }
});
