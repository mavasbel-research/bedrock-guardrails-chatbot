import { defineConfig } from "@playwright/test";

const LIVE_PORT = 4311;

export default defineConfig({
  testDir: "./tests/live",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 90_000 },
  use: {
    baseURL: `http://127.0.0.1:${LIVE_PORT}`,
    viewport: { width: 1280, height: 720 },
    locale: "en-US",
    timezoneId: "UTC",
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [{ name: "live", testMatch: /live\.spec\.ts/ }],
  webServer: {
    command:
      "npm run build && cd ../backend && exec npx tsx src/server/index.ts",
    url: `http://127.0.0.1:${LIVE_PORT}/api/status`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PORT: String(LIVE_PORT),
      HOST: "127.0.0.1",
      SESSION_DB_PATH: "store/live-sessions.db",
    },
  },
});
