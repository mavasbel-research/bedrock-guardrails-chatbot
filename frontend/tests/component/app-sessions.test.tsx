import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../src/App";
import { FakeBackend } from "./fake-backend";

describe("F-C01 empty store boot", () => {
  it("shows status, empty sidebar, focused composer and sends nothing", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    expect(
      await screen.findByText("amazon.nova-micro-v1:0"),
    ).toBeInTheDocument();
    expect(screen.getByText("Guardrail live")).toBeInTheDocument();
    expect(screen.getByText("us-east-1")).toBeInTheDocument();
    expect(screen.getByText("95xday5c95ho · v1")).toBeInTheDocument();
    expect(screen.getByText("0 / 3 turns")).toBeInTheDocument();
    expect(
      screen.getByText("0 / 512 tokens", { selector: "#status-tokens" }),
    ).toBeInTheDocument();
    expect(screen.getByText("No sessions yet")).toBeInTheDocument();
    expect(screen.getByLabelText("Prompt")).toHaveFocus();
    expect(screen.getByText("No turns yet")).toBeInTheDocument();
    expect(backend.requests.filter((item) => item.method === "POST")).toEqual(
      [],
    );
  });

  it("negative: a failing status probe shows the offline banner and disables Send", async () => {
    const backend = new FakeBackend();
    backend.listFails = true;
    backend.statusFails = true;
    backend.install();
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not reach the server",
    );
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});

describe("F-C02 create first safe turn", () => {
  it("posts exactly {prompt}, routes to session, shows sidebar title and SAFE card", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "hello world");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
    expect(screen.getByText("safe reply")).toBeInTheDocument();
    expect(screen.getByText("1 / 3 turns")).toBeInTheDocument();
    expect(window.location.hash).toBe("#/sessions/s-1");
    expect(backend.requestsFor("POST", "/api/sessions")).toHaveLength(1);
    expect(backend.requestsFor("POST", "/api/sessions")[0]?.body).toEqual({
      prompt: "hello world",
    });
    const sidebar = screen.getByRole("navigation", { name: "Sessions" });
    expect(
      within(sidebar).getByRole("button", { name: "hello world" }),
    ).toBeInTheDocument();
  });

  it("adds the created session to the sidebar immediately even before the list refresh and replaces a same-id row", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "Seed title" });
    backend.seed({ id: "s-2", title: "Keep me" });
    backend.install();
    const { unmount } = render(<App />);
    await screen.findByText("Seed title");
    let release!: () => void;
    backend.listGate = new Promise<void>((resolve) => (release = resolve));
    await userEvent.type(screen.getByLabelText("Prompt"), "fresh prompt");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    const nav = screen.getByRole("navigation", { name: "Sessions" });
    await waitFor(() =>
      expect(
        within(nav).getByRole("button", { name: "fresh prompt" }),
      ).toBeInTheDocument(),
    );
    expect(within(nav).getAllByRole("listitem")).toHaveLength(2);
    expect(within(nav).getByText("Keep me")).toBeInTheDocument();
    expect(within(nav).queryByText("Seed title")).not.toBeInTheDocument();
    release();
    unmount();
  });

  it("negative: a 502 on session creation shows an error turn with Retry and no new session", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({ kind: "http", status: 502, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "hello world");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByText("Backend dependency failed (exit 3)."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry turn 1" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0 / 3 turns")).toBeInTheDocument();
    expect(screen.getByText("No sessions yet")).toBeInTheDocument();
    expect(window.location.hash).not.toMatch(/#\/sessions\//);
  });
});

describe("F-C03 follow-up masked then blocked", () => {
  it("renders chips, blocked reason, 3/3 turns and MAX_TURNS disabled composer", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-9", title: "Existing" });
    backend.sendScript.push(
      {
        kind: "turn",
        classification: "masked",
        reply: "mail {EMAIL} or call {PHONE} now",
      },
      { kind: "turn", classification: "blocked" },
    );
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-9");
    render(<App />);
    await screen.findByText("seed reply 1");
    const textarea = screen.getByLabelText("Prompt");
    await userEvent.type(textarea, "second prompt");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("article", { name: "Turn 2: masked" }),
    ).toBeInTheDocument();
    expect(screen.getByText("{EMAIL}").tagName).toBe("CODE");
    expect(screen.getByText("{PHONE}").tagName).toBe("CODE");
    expect(screen.getByText("2 / 3 turns")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 550));
    await userEvent.type(textarea, "third prompt");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("article", { name: "Turn 3: blocked" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Denied topic: guardrail policy · stopReason: guardrail_intervened",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("3 / 3 turns")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(
      screen.getAllByText(
        "This session has reached MAX_TURNS. Start a new chat.",
      ).length,
    ).toBeGreaterThan(0);
  });
});

describe("F-C03 follow-up negative", () => {
  it("negative: a 404 on the follow-up turn shows Session not found", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-9", title: "Existing" });
    backend.sendScript.push({ kind: "http", status: 404, data: {} });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-9");
    render(<App />);
    await screen.findByText("seed reply 1");
    await userEvent.type(screen.getByLabelText("Prompt"), "follow up");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Session not found")).toBeInTheDocument();
  });
});

describe("F-C04 open existing session and refresh", () => {
  it("loads turns oldest to newest and reloads on hashchange", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One", turnCount: 2 });
    backend.seed({ id: "s-2", title: "Two", turnCount: 1 });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    expect(await screen.findByText("seed reply 2")).toBeInTheDocument();
    const cards = screen.getAllByRole("article");
    expect(cards[0]).toHaveTextContent("Safe");
    expect(cards[1]).toHaveTextContent("Safe");
    expect(screen.getByText("2 / 3 turns")).toBeInTheDocument();
    window.history.replaceState(null, "", "#/sessions/s-2");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitFor(() =>
      expect(screen.getByText("1 / 3 turns")).toBeInTheDocument(),
    );
    expect(screen.queryByText("seed reply 2")).not.toBeInTheDocument();
    expect(screen.getByText("seed reply 1")).toBeInTheDocument();
  });

  it("negative: a failing session GET shows Session not found without a transcript", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.getStatusOverride = 500;
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    expect(await screen.findByText("Session not found")).toBeInTheDocument();
    expect(screen.queryByText("seed reply 1")).not.toBeInTheDocument();
  });
});

describe("F-C10 theme toggle and reload persistence", () => {
  it("toggles dark to light and back, writes localStorage and dataset", async () => {
    window.localStorage.setItem("theme", "dark");
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    expect(document.documentElement.dataset.theme).toBe("dark");
    await userEvent.click(
      screen.getByRole("button", { name: "Switch to light theme" }),
    );
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("theme")).toBe("light");
    await userEvent.click(
      screen.getByRole("button", { name: "Switch to dark theme" }),
    );
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("theme")).toBe("dark");
  });

  it("reload resolves the stored theme", async () => {
    window.localStorage.setItem("theme", "light");
    const backend = new FakeBackend();
    backend.install();
    const first = render(<App />);
    await screen.findByText("No sessions yet");
    expect(document.documentElement.dataset.theme).toBe("light");
    first.unmount();
    render(<App />);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(
      screen.getByRole("button", { name: "Switch to dark theme" }),
    ).toBeInTheDocument();
  });

  it("negative: an unknown stored theme falls back to the OS preference", async () => {
    window.localStorage.setItem("theme", "neon");
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    expect(["dark", "light"]).toContain(document.documentElement.dataset.theme);
    expect(window.localStorage.getItem("theme")).toBe("neon");
  });
});

describe("sidebar session selection", () => {
  it("selecting another session updates the hash, loads its transcript and marks it active", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.seed({ id: "s-2", title: "Two" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    await userEvent.click(screen.getByRole("button", { name: "Two" }));
    expect(window.location.hash).toBe("#/sessions/s-2");
    await waitFor(() =>
      expect(screen.getByText("seed reply 1")).toBeInTheDocument(),
    );
    expect(backend.requestsFor("GET", "/api/sessions/s-2")).toHaveLength(1);
    const active = screen.getByRole("button", { name: "Two" }).closest("li")!;
    expect(active).toHaveAttribute("aria-current", "true");
  });
});
