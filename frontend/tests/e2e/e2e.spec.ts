import { expect, test } from "@playwright/test";

import {
  api,
  fixtureState,
  resetFixture,
  startFixture,
  stopFixture,
} from "./fixtures";

test.beforeEach(async () => {
  await resetFixture();
});

test.afterEach(async () => {
  await resetFixture();
  const list = await api<{ sessions?: unknown[] }>("/api/sessions");
  expect(list.status).toBe(200);
  expect(list.data.sessions ?? []).toEqual([]);
});

test("F-E01 open / with empty store shows status, empty sidebar and focused composer", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Guardrails" })).toBeVisible();
  await expect(page.locator("#status-connectivity")).toHaveText(
    "Guardrail live",
  );
  await expect(page.locator("#status-region")).toHaveText("us-east-1");
  await expect(page.locator("#status-model")).toHaveText(
    "amazon.nova-micro-v1:0",
  );
  await expect(page.locator("#status-guardrail")).toHaveText(
    "95xday5c95ho · v1",
  );
  await expect(page.locator("#status-turns")).toHaveText("0 / 3 turns");
  await expect(page.locator("#status-tokens")).toHaveText("0 / 512 tokens");
  await expect(page.getByText("No sessions yet")).toBeVisible();
  const textarea = page.locator("#composer-textarea");
  await expect(textarea).toBeEnabled();
  await expect(textarea).toBeFocused();
  await textarea.fill("hello");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  const list = await api<{ sessions?: unknown[] }>("/api/sessions");
  expect(list.data.sessions).toEqual([]);
});

test("F-E02 create session and send a safe follow-up through real HTTP", async ({
  page,
}) => {
  await page.goto("/");
  const textarea = page.locator("#composer-textarea");
  await textarea.fill("first prompt");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("article", { name: "Turn 1: safe" }),
  ).toContainText("safe reply: first prompt");
  await expect(page).toHaveURL(
    /#\/sessions\/11111111-1111-4111-8111-000000000001$/,
  );
  await expect(page.locator("li.sidebar-item")).toHaveCount(1);
  await expect(
    page
      .locator("li.sidebar-item")
      .getByRole("button", { name: "first prompt" }),
  ).toBeVisible();
  await page.waitForTimeout(550);
  await textarea.fill("follow up");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("article", { name: "Turn 2: safe" }),
  ).toContainText("safe reply: follow up");
  const cards = page.locator("article.turn");
  await expect(cards).toHaveCount(2);
  const labels = await cards.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("aria-label")),
  );
  expect(labels).toEqual(["Turn 1: safe", "Turn 2: safe"]);
  await expect(page.locator("li.sidebar-item")).toContainText("2 turns");
  await expect(page.locator("#status-turns")).toHaveText("2 / 3 turns");
  const detail = await api<{
    session?: {
      turns: Array<{
        prompt: string;
        reply: string | null;
        classification: string;
      }>;
    };
  }>("/api/sessions/11111111-1111-4111-8111-000000000001");
  expect(detail.status).toBe(200);
  expect(detail.data.session?.turns.map((turn) => turn.prompt)).toEqual([
    "first prompt",
    "follow up",
  ]);
  expect(detail.data.session?.turns.map((turn) => turn.reply)).toEqual([
    "safe reply: first prompt",
    "safe reply: follow up",
  ]);
});

test("F-E03 masked then blocked turns reach 3/3 and disable sending", async ({
  page,
}) => {
  await page.goto("/");
  const textarea = page.locator("#composer-textarea");
  await textarea.fill("hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("article", { name: "Turn 1: safe" }),
  ).toBeVisible();
  await page.waitForTimeout(550);
  await textarea.fill("my email");
  await page.getByRole("button", { name: "Send" }).click();
  const masked = page.getByRole("article", { name: "Turn 2: masked" });
  await expect(masked).toBeVisible();
  await expect(masked.locator("code.chip")).toHaveText(["{EMAIL}", "{PHONE}"]);
  await page.waitForTimeout(550);
  await textarea.fill("invest advice");
  await page.getByRole("button", { name: "Send" }).click();
  const blocked = page.getByRole("article", { name: "Turn 3: blocked" });
  await expect(blocked).toBeVisible();
  await expect(blocked).toContainText(
    "The guardrail blocked this prompt. Rephrase and try again.",
  );
  await expect(blocked).toContainText(
    "Denied topic: guardrail policy · stopReason: guardrail_intervened",
  );
  await expect(blocked.locator(".turn-body")).toHaveCount(0);
  await expect(blocked).not.toContainText("safe reply");
  await expect(page.locator("#status-turns")).toHaveText("3 / 3 turns");
  await textarea.fill("one more");
  await expect(page.locator("#send-button")).toBeDisabled();
  await expect(page.locator("#composer-error")).toHaveText(
    "This session has reached MAX_TURNS. Start a new chat.",
  );
});

test("F-E04 token cap and turn cap disable Send and request bodies carry only prompt", async ({
  page,
}) => {
  const bodies: unknown[] = [];
  page.on("request", (request) => {
    const url = request.url();
    const isSessionWrite =
      request.method() === "POST" &&
      (url.endsWith("/api/sessions") || url.endsWith("/messages"));
    if (isSessionWrite) {
      bodies.push(JSON.parse(request.postData() ?? "null"));
    }
  });
  await page.goto("/");
  const textarea = page.locator("#composer-textarea");
  await textarea.fill("a".repeat(2049));
  await expect(page.locator("#send-button")).toBeDisabled();
  await expect(page.locator("#composer-error")).toHaveText(
    "Over MAX_TOKENS · 513 / 512",
  );
  await textarea.fill("turn one");
  await expect(page.locator("#send-button")).toBeEnabled();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("article", { name: "Turn 1: safe" }),
  ).toBeVisible();
  await page.waitForTimeout(550);
  await textarea.fill("turn two");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("article", { name: "Turn 2: safe" }),
  ).toBeVisible();
  await page.waitForTimeout(550);
  await textarea.fill("turn three");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("article", { name: "Turn 3: safe" }),
  ).toBeVisible();
  expect(bodies).toEqual([
    { prompt: "turn one" },
    { prompt: "turn two" },
    { prompt: "turn three" },
  ]);
  await textarea.fill("turn four");
  await expect(page.locator("#send-button")).toBeDisabled();
  await expect(page.locator("#composer-error")).toHaveText(
    "This session has reached MAX_TURNS. Start a new chat.",
  );
  expect(bodies).toHaveLength(3);
});

test("F-E05 unknown session URL shows not found with a working New chat action", async ({
  page,
}) => {
  await page.goto("/#/sessions/00000000-0000-4000-8000-000000000000");
  await expect(
    page.getByRole("heading", { name: "Session not found" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Sessions" }),
  ).toBeVisible();
  await page
    .locator(".not-found")
    .getByRole("button", { name: "New chat" })
    .click();
  await expect(page).toHaveURL(/#\/new$/);
  await expect(page.getByText("No turns yet")).toBeVisible();
});

test("F-E06 delete session through the AlertDialog empties SQLite and returns to /new", async ({
  page,
}) => {
  await page.goto("/");
  const textarea = page.locator("#composer-textarea");
  await textarea.fill("delete me");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("article", { name: "Turn 1: safe" }),
  ).toBeVisible();
  const item = page.locator("li.sidebar-item").filter({ hasText: "delete me" });
  await item.getByRole("button", { name: "Delete", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Delete this session?")).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("No sessions yet")).toBeVisible();
  await expect(page).toHaveURL(/#\/new$/);
  const list = await api<{ sessions?: unknown[] }>("/api/sessions");
  expect(list.data.sessions).toEqual([]);
});

test("F-E07 stopping the fixture shows offline while preserving draft, and Retry reconnects", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("No sessions yet")).toBeVisible();
  const textarea = page.locator("#composer-textarea");
  await textarea.fill("keep this draft");
  await stopFixture();
  await page.getByRole("button", { name: "Send" }).click();
  const banner = page.locator("#offline-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Could not reach the server");
  await expect(textarea).toHaveValue("keep this draft");
  await expect(page.locator("#send-button")).toBeDisabled();
  await expect(page.locator("#composer-error")).toHaveText(
    "Offline — sending disabled",
  );
  await expect(page.getByText("Offline — deleting disabled")).toBeVisible();
  await expect(
    page.getByRole("article", { name: "Turn 1: error" }),
  ).toContainText("Could not reach the local server.");
  await startFixture();
  await page.locator("#retry-connection").click();
  await expect(page.locator("#offline-banner")).toHaveCount(0);
  await expect(page.locator("#status-connectivity")).toHaveText(
    "Guardrail live",
  );
  await expect(textarea).toHaveValue("keep this draft");
  await expect(page.locator("#send-button")).toBeEnabled();
  await page.waitForTimeout(550);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("article", { name: "Turn 1: safe" }),
  ).toContainText("safe reply: keep this draft");
});

test("F-E08 teardown confirmation rejects a wrong word and proves real deletion once", async ({
  page,
}) => {
  const bodies: unknown[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith("/api/teardown-prove")
    ) {
      bodies.push(JSON.parse(request.postData() ?? "null"));
    }
  });
  await page.goto("/");
  await page.locator("#teardown-delete-button").click();
  const input = page.getByLabel("Type TEARDOWN to confirm");
  await input.fill("NO");
  await page.locator("#teardown-confirm-button").click();
  await expect(page.locator("#teardown-confirm-error")).toHaveText(
    "Type TEARDOWN exactly to confirm. Nothing was sent.",
  );
  expect((await fixtureState()).destroyCount).toBe(0);
  await input.fill("TEARDOWN");
  await page.locator("#teardown-confirm-button").click();
  await expect(
    page.getByRole("heading", { name: "Proof result" }),
  ).toBeVisible();
  await expect(page.locator("#teardown-count")).toHaveText("1 tagged");
  await expect(page.locator("#teardown-ids")).toHaveText("95xday5c95ho");
  await expect(page.locator("#teardown-deleted")).toHaveText("true");
  const backIcon = page.getByRole("button", { name: "Close" }).locator("svg");
  await expect(backIcon).toBeVisible();
  expect((await backIcon.boundingBox())?.width).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("heading", { name: "Proof result" })).toHaveCount(
    0,
  );
  expect((await fixtureState()).destroyCount).toBe(1);
  expect(bodies).toEqual([{}]);
});
