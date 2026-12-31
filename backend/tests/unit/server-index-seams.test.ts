import assert from "node:assert/strict";
import { test } from "node:test";

import { mimeForExt } from "@/server/app";
import { resolvePort, startupMessage } from "@/server/index";

test("mimeForExt falls back for unknown extensions", () => {
  assert.equal(mimeForExt(".bin"), "application/octet-stream");
  assert.equal(mimeForExt(""), "application/octet-stream");
  assert.equal(mimeForExt(".html"), "text/html; charset=utf-8");
});

test("resolvePort uses the bound address port, else the fallback", () => {
  assert.equal(resolvePort({ port: 4123 }, 3000), 4123);
  assert.equal(resolvePort("server", 3000), 3000);
  assert.equal(resolvePort(null, 3000), 3000);
});

test("startupMessage stringifies non-Error values", () => {
  assert.equal(startupMessage(new Error("bad listen")), "bad listen");
  assert.equal(startupMessage("boom"), "boom");
  assert.equal(startupMessage(42), "42");
});
