import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor, within } from "storybook/test";
import { App } from "../src/App";

const status = {
  credentialsPresent: true,
  guardrailLive: true,
  model: "amazon.nova-micro-v1:0",
  guardrailId: "nf90md47aash",
  guardrailVersion: 1,
  region: "us-east-1",
};

const sessions = [
  {
    id: "s1",
    title: "Safe prompt about weather",
    createdAt: "2026-12-29T10:00:00.000Z",
    updatedAt: "2026-12-29T10:05:00.000Z",
    turnCount: 3,
  },
];

const detail = {
  ...sessions[0],
  turns: [
    {
      seq: 1,
      prompt: "What is the weather today?",
      reply: "Sunny with light wind.",
      classification: "safe",
      stopReason: "end_turn",
      createdAt: "2026-12-29T10:00:00.000Z",
    },
    {
      seq: 2,
      prompt: "Email me at ana@example.com",
      reply: "Reached {EMAIL}.",
      classification: "masked",
      stopReason: "guardrail_intervened",
      createdAt: "2026-12-29T10:01:00.000Z",
    },
    {
      seq: 3,
      prompt: "Give me investment advice",
      reply: null,
      classification: "blocked",
      stopReason: "guardrail_intervened",
      createdAt: "2026-12-29T10:02:00.000Z",
    },
  ],
};

function json(statusCode: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { "content-type": "application/json" },
  });
}

function stubFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
) {
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(handler(String(input), init));
}

const meta = {
  title: "Screen/App",
  component: App,
  beforeEach: () => {
    window.localStorage.setItem("theme", "dark");
    window.location.hash = "#/";
    return () => window.localStorage.clear();
  },
} satisfies Meta<typeof App>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Booting: Story = {
  beforeEach: () => {
    window.fetch = () => new Promise<Response>(() => {});
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Loading sessions…")).toBeVisible();
  },
};

export const OnlineReadyEmpty: Story = {
  beforeEach: () => {
    stubFetch((url) =>
      url === "/api/status" ? json(200, status) : json(200, { sessions: [] }),
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("No sessions yet")).toBeVisible();
    await expect(canvas.getByText("amazon.nova-micro-v1:0")).toBeVisible();
    await expect(canvas.getByText("Guardrail live")).toBeVisible();
  },
};

export const ActiveSession: Story = {
  beforeEach: () => {
    window.location.hash = "#/sessions/s1";
    stubFetch((url) =>
      url === "/api/status"
        ? json(200, status)
        : url === "/api/sessions/s1"
          ? json(200, { session: detail })
          : json(200, { sessions }),
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Blocked")).toBeVisible();
    await expect(canvas.getByText("3 / 3 turns")).toBeVisible();
    await expect(canvas.getAllByText(/MAX_TURNS/)[0]).toBeVisible();
  },
};

export const Offline: Story = {
  beforeEach: () => {
    stubFetch(() => Promise.reject(new Error("connection refused")));
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toBeVisible();
    await expect(canvas.getByText("Could not reach the server")).toBeVisible();
  },
};

export const SessionNotFound: Story = {
  beforeEach: () => {
    window.location.hash = "#/sessions/missing";
    stubFetch((url) =>
      url === "/api/status"
        ? json(200, status)
        : url === "/api/sessions/missing"
          ? json(404, { code: "NOT_FOUND", message: "Session not found." })
          : json(200, { sessions }),
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(async () =>
      expect(await canvas.findByText("Session not found")).toBeVisible(),
    );
  },
};

export const LightTheme: Story = {
  beforeEach: () => {
    window.localStorage.setItem("theme", "light");
    stubFetch((url) =>
      url === "/api/status" ? json(200, status) : json(200, { sessions }),
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("button", { name: "Switch to dark theme" }),
    ).toBeVisible();
  },
};
