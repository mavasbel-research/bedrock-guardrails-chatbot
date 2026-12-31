// Test-only preload for the server e2e subprocesses: exits cleanly on
// SIGTERM so V8 flushes the child coverage profile into NODE_V8_COVERAGE
// (a default SIGTERM death writes no profile). Adds no route and changes no
// server behavior; the composition root src/server/index.ts runs unchanged.
process.on("SIGTERM", () => {
  process.exit(0);
});
