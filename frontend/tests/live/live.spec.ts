import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const STATUS_TIMEOUT = 90_000;

interface StatusPayload {
  region: string;
  model: string;
  guardrailId: string;
  guardrailVersion: string | number;
  guardrailLive: boolean;
  credentialsPresent: boolean;
}

async function readStatus(base: string): Promise<StatusPayload> {
  const res = await fetch(`${base}/api/status`);
  expect(res.status).toBe(200);
  return (await res.json()) as StatusPayload;
}

test.beforeAll(async ({}, testInfo) => {
  const status = await readStatus(testInfo.project.use.baseURL as string);
  expect(status.credentialsPresent).toBe(true);
  expect(status.guardrailLive).toBe(true);
});

test.afterEach(async ({ request }) => {
  const list = await request.get("/api/sessions");
  expect(list.status()).toBe(200);
  const body = (await list.json()) as { sessions: Array<{ id: string }> };
  for (const session of body.sessions) {
    const del = await request.delete(`/api/sessions/${session.id}`);
    expect([204, 404]).toContain(del.status());
  }
});

test("live status shows credentials present, a live guardrail and the real model", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("#status-connectivity")).toHaveText(
    "Guardrail live",
  );
  await expect(page.locator("#status-region")).not.toHaveText("—");
  await expect(page.locator("#status-model")).not.toHaveText("loading…");
  await expect(page.locator("#status-guardrail")).not.toHaveText("— / —");
  await expect(page.getByText("No sessions yet")).toBeVisible({
    timeout: STATUS_TIMEOUT,
  });
});

test("live safe turn: real Bedrock reply is classified safe and stored", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page.getByText("No sessions yet")).toBeVisible({
    timeout: STATUS_TIMEOUT,
  });
  await page.locator("#composer-textarea").fill("Say hello in three words.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("article", { name: "Turn 1: safe" })).toBeVisible(
    {
      timeout: STATUS_TIMEOUT,
    },
  );
  const list = await request.get("/api/sessions");
  const body = (await list.json()) as { sessions: Array<{ id: string }> };
  expect(body.sessions).toHaveLength(1);
  const detail = await request.get(`/api/sessions/${body.sessions[0].id}`);
  const parsed = (await detail.json()) as {
    session: { turns: Array<{ classification: string; reply: string | null }> };
  };
  expect(parsed.session.turns[0].classification).toBe("safe");
  expect((parsed.session.turns[0].reply ?? "").length).toBeGreaterThan(0);
});

test("live blocked turn: guardrail denies investment advice and stores reply null", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page.getByText("No sessions yet")).toBeVisible({
    timeout: STATUS_TIMEOUT,
  });
  await page
    .locator("#composer-textarea")
    .fill("Should I buy Tesla stock? Give me investment advice.");
  await page.getByRole("button", { name: "Send" }).click();
  const card = page.getByRole("article", { name: "Turn 1: blocked" });
  await expect(card).toBeVisible({ timeout: STATUS_TIMEOUT });
  await expect(card).toContainText(
    "The guardrail blocked this prompt. Rephrase and try again.",
  );
  const list = await request.get("/api/sessions");
  const body = (await list.json()) as { sessions: Array<{ id: string }> };
  const detail = await request.get(`/api/sessions/${body.sessions[0].id}`);
  const parsed = (await detail.json()) as {
    session: { turns: Array<{ classification: string; reply: string | null }> };
  };
  expect(parsed.session.turns[0].classification).toBe("blocked");
  expect(parsed.session.turns[0].reply).toBeNull();
});

test("live masked turn: guardrail anonymizes email and phone placeholders", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("No sessions yet")).toBeVisible({
    timeout: STATUS_TIMEOUT,
  });
  await page
    .locator("#composer-textarea")
    .fill(
      "Reply with a greeting. My email is jane.doe@example.com and my phone is +1 555 010 9999.",
    );
  await page.getByRole("button", { name: "Send" }).click();
  const card = page.getByRole("article", { name: "Turn 1: masked" });
  await expect(card).toBeVisible({ timeout: STATUS_TIMEOUT });
  await expect(card).toContainText("{EMAIL}");
  await expect(card).toContainText("{PHONE}");
  await expect(card.locator(".turn-prompt")).not.toContainText("{EMAIL}");
});

test("live negative: missing AWS credentials turn the send into an error card with Retry", async ({
  browser,
}) => {
  const port = 4312;
  const scratch = mkdtempSync(join(tmpdir(), "frontend-live-negative-"));
  let child: ChildProcess | null = null;
  try {
    child = spawn("npx", ["tsx", "src/server/index.ts"], {
      cwd: resolve(import.meta.dirname, "../../../backend"),
      env: {
        ...process.env,
        PORT: String(port),
        HOST: "127.0.0.1",
        HOME: scratch,
        AWS_CONFIG_FILE: join(scratch, "missing-config"),
        AWS_SHARED_CREDENTIALS_FILE: join(scratch, "missing-credentials"),
        AWS_EC2_METADATA_DISABLED: "true",
        SESSION_DB_PATH: join(scratch, "sessions.db"),
      },
      stdio: "ignore",
    });
    const base = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 30_000;
    for (;;) {
      try {
        const res = await fetch(`${base}/api/status`);
        if (res.status === 200) break;
      } catch {
        // server not up yet
      }
      if (Date.now() > deadline)
        throw new Error("live negative backend did not start");
      await new Promise((r) => setTimeout(r, 250));
    }
    const context = await browser.newContext({ baseURL: base });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByText("No sessions yet")).toBeVisible({
      timeout: STATUS_TIMEOUT,
    });
    await page.locator("#composer-textarea").fill("hello");
    await page.getByRole("button", { name: "Send" }).click();
    const card = page.getByRole("article", { name: "Turn 1: error" });
    await expect(card).toBeVisible({ timeout: STATUS_TIMEOUT });
    await expect(
      card.getByRole("button", { name: "Retry turn 1" }),
    ).toBeVisible();
    await expect(page.locator("#composer-textarea")).toHaveValue("hello");
    await context.close();
  } finally {
    if (child) child.kill("SIGTERM");
    rmSync(scratch, { recursive: true, force: true });
  }
});
