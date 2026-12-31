import { expect, type Page, test } from "@playwright/test";

import {
  api,
  checkModeFixture,
  failDeleteFixture,
  FIXED_CLOCK,
  resetFixture,
  stopFixture,
} from "./fixtures";

type Theme = "dark" | "light";

interface SessionDetail {
  id: string;
  turns: unknown[];
}

async function prepare(page: Page, theme: Theme): Promise<void> {
  await page.addInitScript((value) => {
    window.localStorage.setItem("theme", value);
  }, theme);
  await page.clock.setFixedTime(FIXED_CLOCK);
}

async function waitLoaded(page: Page): Promise<void> {
  await expect(page.locator("#status-model")).toHaveText(
    "amazon.nova-micro-v1:0",
  );
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

async function createSession(prompt: string): Promise<SessionDetail> {
  const res = await api<{ session: SessionDetail }>("/api/sessions", {
    method: "POST",
    body: JSON.stringify({ prompt }),
  });
  expect(res.status).toBe(201);
  return res.data.session;
}

async function appendTurn(sessionId: string, prompt: string): Promise<void> {
  const res = await api<{ session: SessionDetail }>(
    `/api/sessions/${sessionId}/messages`,
    { method: "POST", body: JSON.stringify({ prompt }) },
  );
  expect(res.status).toBe(201);
}

async function seedSafeSession(turns: string[]): Promise<SessionDetail> {
  const session = await createSession(turns[0]);
  for (const prompt of turns.slice(1)) {
    await appendTurn(session.id, prompt);
  }
  return session;
}

test.beforeEach(async () => {
  await resetFixture();
});

test.afterEach(async () => {
  await resetFixture();
});

const THEMES: Theme[] = ["dark", "light"];

for (const theme of THEMES) {
  test(`F-V01 new session empty ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await page.goto("/");
    await waitLoaded(page);
    await expect(page.getByText("No sessions yet")).toBeVisible();
    await expect(page.getByText("No turns yet")).toBeVisible();
    await expect(page).toHaveScreenshot(`F-V01-new-session-${theme}.png`);
  });

  test(`F-V02 open session with two safe turns ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    const session = await seedSafeSession([
      "Explain guardrail filters",
      "How are phone numbers handled?",
    ]);
    await page.goto(`/#/sessions/${session.id}`);
    await waitLoaded(page);
    await expect(
      page.getByRole("article", { name: "Turn 1: safe" }),
    ).toBeVisible();
    await expect(
      page.getByRole("article", { name: "Turn 2: safe" }),
    ).toBeVisible();
    await expect(page.locator("li.sidebar-item-active")).toContainText(
      "Explain guardrail filters",
    );
    await expect(page.locator("#status-turns")).toHaveText("2 / 3 turns");
    await expect(page).toHaveScreenshot(`F-V02-two-safe-turns-${theme}.png`);
  });

  test(`F-V03 safe masked blocked mix ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    const session = await seedSafeSession([
      "hello",
      "my email",
      "invest advice",
    ]);
    await page.goto(`/#/sessions/${session.id}`);
    await waitLoaded(page);
    await expect(
      page.getByRole("article", { name: "Turn 1: safe" }),
    ).toBeVisible();
    await expect(
      page.getByRole("article", { name: "Turn 2: masked" }),
    ).toBeVisible();
    await expect(
      page.getByRole("article", { name: "Turn 3: blocked" }),
    ).toBeVisible();
    await expect(page.locator("#status-turns")).toHaveText("3 / 3 turns");
    await expect(page).toHaveScreenshot(
      `F-V03-safe-masked-blocked-${theme}.png`,
    );
  });

  test(`F-V04 AlertDialog delete failure ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await seedSafeSession(["Hello"]);
    await seedSafeSession(["Explain guardrail filters"]);
    await failDeleteFixture();
    await page.goto("/");
    await waitLoaded(page);
    const item = page.locator("li.sidebar-item").filter({ hasText: "Hello" });
    await item.getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText("Delete this session?")).toBeVisible();
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(dialog).toContainText(
      "Could not delete session. Try again or Cancel.",
    );
    await expect(page).toHaveScreenshot(
      `F-V04-delete-failed-dialog-${theme}.png`,
    );
  });

  test(`F-V05 pending turn ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await page.goto("/");
    await waitLoaded(page);
    await page.locator("#composer-textarea").fill("pending reply");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByRole("article", { name: "Turn 1: pending" }),
    ).toContainText("Waiting for the guardrail verdict…");
    await expect(page).toHaveScreenshot(`F-V05-pending-${theme}.png`);
  });

  test(`F-V05 error turn with retry ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await page.goto("/");
    await waitLoaded(page);
    await page.locator("#composer-textarea").fill("fail please");
    await page.getByRole("button", { name: "Send" }).click();
    const errorCard = page.getByRole("article", { name: "Turn 1: error" });
    await expect(errorCard).toContainText("fixture chat failure");
    await expect(
      errorCard.getByRole("button", { name: "Retry turn 1" }),
    ).toBeVisible();
    await expect(page).toHaveScreenshot(`F-V05-error-${theme}.png`);
  });

  test(`F-V06 composer over MAX_TOKENS ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await page.goto("/");
    await waitLoaded(page);
    await page.locator("#composer-textarea").fill("a".repeat(3000));
    await expect(page.locator("#composer-error")).toHaveText(
      "Over MAX_TOKENS · 750 / 512",
    );
    await expect(page.locator("#send-button")).toBeDisabled();
    await expect(page.locator("#token-estimate")).toHaveText(
      "750 / 512 tokens",
    );
    await expect(page).toHaveScreenshot(`F-V06-over-max-tokens-${theme}.png`);
  });

  test(`F-V06 composer at MAX_TURNS ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    const session = await seedSafeSession(["one", "two", "three"]);
    await page.goto(`/#/sessions/${session.id}`);
    await waitLoaded(page);
    await expect(page.locator("#status-turns")).toHaveText("3 / 3 turns");
    await page.locator("#composer-textarea").fill("one more");
    await expect(page.locator("#composer-error")).toHaveText(
      "This session has reached MAX_TURNS. Start a new chat.",
    );
    await expect(page.locator("#send-button")).toBeDisabled();
    await expect(page).toHaveScreenshot(`F-V06-at-max-turns-${theme}.png`);
  });

  test(`F-V07 session not found ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await seedSafeSession(["Hello"]);
    await page.goto("/#/sessions/00000000-0000-4000-8000-000000000000");
    await waitLoaded(page);
    await expect(
      page.getByRole("heading", { name: "Session not found" }),
    ).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Sessions" }),
    ).toBeVisible();
    await expect(page).toHaveScreenshot(`F-V07-session-not-found-${theme}.png`);
  });

  test(`F-V08 offline banner with preserved draft and transcript ${theme}`, async ({
    page,
  }) => {
    await prepare(page, theme);
    const session = await seedSafeSession(["first prompt"]);
    await page.goto(`/#/sessions/${session.id}`);
    await waitLoaded(page);
    await expect(
      page.getByRole("article", { name: "Turn 1: safe" }),
    ).toBeVisible();
    await page.locator("#composer-textarea").fill("keep this draft");
    await stopFixture();
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator("#offline-banner")).toBeVisible();
    await expect(page.locator("#composer-textarea")).toHaveValue(
      "keep this draft",
    );
    await expect(
      page.getByRole("article", { name: "Turn 2: error" }),
    ).toBeVisible();
    await expect(page).toHaveScreenshot(`F-V08-offline-banner-${theme}.png`);
  });

  test(`F-V09 long title and blocked card ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    const longTitle = "blocked policy reason ".padEnd(60, "x");
    expect(longTitle).toHaveLength(60);
    const session = await createSession(longTitle);
    await page.goto(`/#/sessions/${session.id}`);
    await waitLoaded(page);
    const blocked = page.getByRole("article", { name: "Turn 1: blocked" });
    await expect(blocked).toBeVisible();
    await expect(
      page
        .locator("li.sidebar-item-active")
        .getByRole("button", { name: longTitle }),
    ).toBeVisible();
    await expect(page).toHaveScreenshot(
      `F-V09-long-title-blocked-${theme}.png`,
    );
  });

  test(`F-V10 teardown confirmation ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await page.goto("/");
    await waitLoaded(page);
    await page.locator("#teardown-delete-button").click();
    await expect(page.getByLabel("Type TEARDOWN to confirm")).toBeVisible();
    await expect(page).toHaveScreenshot(`F-V10-teardown-confirm-${theme}.png`);
  });

  test(`F-V10 teardown result ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await page.goto("/");
    await waitLoaded(page);
    await page.locator("#teardown-delete-button").click();
    await page.getByLabel("Type TEARDOWN to confirm").fill("TEARDOWN");
    await page.locator("#teardown-confirm-button").click();
    await expect(
      page.getByRole("heading", { name: "Proof result" }),
    ).toBeVisible();
    await expect(page.locator("#teardown-deleted")).toHaveText("true");
    await expect(page).toHaveScreenshot(`F-V10-teardown-result-${theme}.png`);
  });

  test(`F-V10 teardown check-mode result ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await checkModeFixture();
    await page.goto("/");
    await waitLoaded(page);
    await page.locator("#teardown-button").click();
    await expect(
      page.getByRole("heading", { name: "Proof result" }),
    ).toBeVisible();
    await expect(page.locator("#teardown-deleted")).toHaveText(
      "false (check mode)",
    );
    await expect(page).toHaveScreenshot(
      `F-V10-teardown-check-mode-${theme}.png`,
    );
  });
}
