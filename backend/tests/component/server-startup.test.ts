// Component: composition root (server/index.ts) with real loopback listen —
// zero AWS calls (adapters are constructed, never used; converse is never
// invoked). Covers start() success, listen failure (occupied port), and the
// main() exit-code map. Import-time argv handling and the post-listen error
// tap are documented as uncoverable in-tier (see step record).
import { createServer, Server } from "node:http";
import { createServer as createNetServer } from "node:net";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import assert from "node:assert/strict";

import { main, start } from "@/server/index";
import { fakeLifecycle } from "../fake-lifecycle.ts";

const MERGED_KEYS = ["HOST", "PORT", "ALLOW_NON_LOOPBACK"] as const;

function savedEnv(): Record<string, string | undefined> {
  return {
    HOST: process.env["HOST"],
    PORT: process.env["PORT"],
    ALLOW_NON_LOOPBACK: process.env["ALLOW_NON_LOOPBACK"],
  };
}

function restoreEnv(saved: Record<string, string | undefined>): void {
  for (const key of MERGED_KEYS) {
    if (saved[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = saved[key];
    }
  }
}

async function freePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve) => {
    probe.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve) => {
    probe.close(() => {
      resolve();
    });
  });
  return port;
}

async function occupy(port: number): Promise<() => Promise<void>> {
  const blocker = createServer();
  await new Promise<void>((resolve) => {
    blocker.listen(port, "127.0.0.1", () => {
      resolve();
    });
  });
  return () =>
    new Promise<void>((resolve) => {
      blocker.close(() => {
        resolve();
      });
    });
}

test("start listens on loopback and reports a real object address", async (t) => {
  const saved = savedEnv();
  const port = await freePort();
  process.env["HOST"] = "127.0.0.1";
  process.env["PORT"] = String(port);
  delete process.env["ALLOW_NON_LOOPBACK"];
  t.after(() => {
    restoreEnv(saved);
  });
  const handles = await start({ lifecycle: fakeLifecycle() });
  t.after(async () => {
    await new Promise<void>((resolve) => {
      handles.server.close(() => {
        resolve();
      });
    });
  });
  assert.equal(handles.host, "127.0.0.1");
  assert.equal(handles.port, port);
  // A TCP listen always yields an object address: the ternary fallback in
  // start() (`: transport.port`) is unreachable through this path.
  const address = handles.server.address();
  assert.equal(typeof address, "object");
  assert.ok(address !== null);
  assert.equal((address as AddressInfo).port, port);
});

test("post-listen server errors are logged, not thrown", async (t) => {
  const saved = savedEnv();
  const port = await freePort();
  process.env["HOST"] = "127.0.0.1";
  process.env["PORT"] = String(port);
  delete process.env["ALLOW_NON_LOOPBACK"];
  t.after(() => {
    restoreEnv(saved);
  });
  const handles = await start({ lifecycle: fakeLifecycle() });
  t.after(async () => {
    await new Promise<void>((resolve) => {
      handles.server.close(() => {
        resolve();
      });
    });
  });
  const logged: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args.map((arg) => String(arg)).join(" "));
  };
  try {
    handles.server.emit("error", new Error("tap-check-123"));
  } finally {
    console.error = originalError;
  }
  assert.ok(logged.some((line) => line.includes("tap-check-123")));
});

test("start rejects when the port is already occupied", async (t) => {
  const saved = savedEnv();
  const port = await freePort();
  const release = await occupy(port);
  t.after(async () => {
    await release();
  });
  process.env["HOST"] = "127.0.0.1";
  process.env["PORT"] = String(port);
  delete process.env["ALLOW_NON_LOOPBACK"];
  t.after(() => {
    restoreEnv(saved);
  });
  await assert.rejects(start({ lifecycle: fakeLifecycle() }), /EADDRINUSE/);
});

test("main returns 0 after a successful listen", async (t) => {
  const saved = savedEnv();
  const port = await freePort();
  process.env["HOST"] = "127.0.0.1";
  process.env["PORT"] = String(port);
  delete process.env["ALLOW_NON_LOOPBACK"];
  t.after(() => {
    restoreEnv(saved);
  });
  // main() keeps only the exit code: close the listener it leaves behind by
  // handle, filtered to our test port, so the test process can exit.
  t.after(async () => {
    const handles = (
      process as unknown as { _getActiveHandles: () => unknown[] }
    )._getActiveHandles();
    const closings: Promise<void>[] = [];
    for (const handle of handles) {
      if (!(handle instanceof Server)) {
        continue;
      }
      const address = handle.address();
      if (
        typeof address === "object" &&
        address !== null &&
        address.port === port
      ) {
        closings.push(
          new Promise<void>((resolve) => {
            handle.close(() => {
              resolve();
            });
          }),
        );
      }
    }
    await Promise.all(closings);
  });
  const code = await main({ lifecycle: fakeLifecycle() });
  assert.equal(code, 0);
});

test("main returns 2 for a non-loopback HOST without confirmation", async (t) => {
  const saved = savedEnv();
  process.env["HOST"] = "203.0.113.9";
  delete process.env["ALLOW_NON_LOOPBACK"];
  t.after(() => {
    restoreEnv(saved);
  });
  const code = await main({ lifecycle: fakeLifecycle() });
  assert.equal(code, 2);
});

test("main returns 1 when listen fails with a plain Error", async (t) => {
  const saved = savedEnv();
  const port = await freePort();
  const release = await occupy(port);
  t.after(async () => {
    await release();
  });
  process.env["HOST"] = "127.0.0.1";
  process.env["PORT"] = String(port);
  delete process.env["ALLOW_NON_LOOPBACK"];
  t.after(() => {
    restoreEnv(saved);
  });
  const code = await main({ lifecycle: fakeLifecycle() });
  assert.equal(code, 1);
});
