import { defineConfig } from "@playwright/test";

import { BASE_URL, FIXTURE_PORT } from "./tests/e2e/fixtures";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: {
    timeout: 7_000,
    toHaveScreenshot: {
      maxDiffPixels: 0,
      threshold: 0.01,
      animations: "disabled",
      caret: "hide",
      scale: "css",
    },
  },
  snapshotPathTemplate: "{testDir}/../visual-baselines/{arg}{ext}",
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "UTC",
    colorScheme: "dark",
    reducedMotion: "reduce",
    trace: "off",
    screenshot: "off",
    video: "off",
    launchOptions: { args: ["--disable-gpu", "--force-color-profile=srgb"] },
  },
  projects: [
    { name: "e2e", testMatch: /e2e\.spec\.ts/ },
    { name: "visual", testMatch: /visual\.spec\.ts/ },
  ],
  webServer: {
    command:
      "node --import ../backend/tests/ts-loader.mjs tests/e2e/fixture-server.ts",
    url: `http://127.0.0.1:${FIXTURE_PORT}/api/status`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
