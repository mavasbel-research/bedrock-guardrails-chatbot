import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../src/App";
import { FakeBackend } from "./fake-backend";

describe("F-C05 unknown session id", () => {
  it("renders Session not found with working New chat and keeps the sidebar", async () => {
    const backend = new FakeBackend();
    backend.install();
    window.history.replaceState(null, "", "#/sessions/unknown-id");
    render(<App />);
    expect(await screen.findByText("Session not found")).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Sessions" }),
    ).toBeInTheDocument();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Session not found");
    await userEvent.click(
      within(alert).getByRole("button", { name: "New chat" }),
    );
    expect(window.location.hash).toBe("#/new");
    expect(
      await screen.findByRole("heading", { name: "New conversation" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Session not found")).not.toBeInTheDocument();
    expect(screen.getByText("No turns yet")).toBeInTheDocument();
  });

  it("negative: non-404 failed session response is treated as not found", async () => {
    const backend = new FakeBackend();
    backend.getStatusOverride = 500;
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    expect(await screen.findByText("Session not found")).toBeInTheDocument();
  });
});

describe("F-C07 send validation and dependency failure", () => {
  it("400 keyed MAX_TOKENS shows composer error, no optimistic turn, and clears on typing", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({
      kind: "http",
      status: 400,
      data: { key: "MAX_TOKENS", message: "Prompt is too large." },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "too big");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      (await screen.findAllByText("MAX_TOKENS: Prompt is too large.")).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.getByText("0 / 3 turns")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Prompt"), "!");
    expect(
      screen.queryByText("MAX_TOKENS: Prompt is too large."),
    ).not.toBeInTheDocument();
  });

  it("400 keyed MAX_TURNS and prompt preserve their key and default Bad input message", async () => {
    for (const key of ["MAX_TURNS", "prompt"] as const) {
      const backend = new FakeBackend();
      backend.sendScript.push({ kind: "http", status: 400, data: { key } });
      backend.install();
      const view = render(<App />);
      await screen.findByText("No sessions yet");
      await userEvent.type(screen.getByLabelText("Prompt"), "x");
      await userEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(
        (await screen.findAllByText(`${key}: Bad input.`)).length,
      ).toBeGreaterThan(0);
      view.unmount();
      window.history.replaceState(null, "", "/");
    }
  });

  it("negative: unknown 400 key maps to DEPENDENCY_ERROR with message and default", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({
      kind: "http",
      status: 400,
      data: { key: "RATE_LIMIT", message: "Slow down." },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      (await screen.findAllByText("DEPENDENCY_ERROR: Slow down.")).length,
    ).toBeGreaterThan(0);
  });

  it("502 shows an error card and Retry resends the same prompt", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.sendScript.push(
      {
        kind: "http",
        status: 502,
        data: { message: "Backend dependency failed." },
      },
      { kind: "turn", classification: "safe", reply: "retry reply" },
    );
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    await userEvent.type(screen.getByLabelText("Prompt"), "retry me");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("article", { name: "Turn 2: error" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Backend dependency failed.")).toBeInTheDocument();
    expect(screen.getByText("1 / 3 turns")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry turn 2" }));
    expect(
      await screen.findByRole("article", { name: "Turn 2: safe" }),
    ).toBeInTheDocument();
    expect(screen.getByText("retry reply")).toBeInTheDocument();
    expect(screen.getByText("2 / 3 turns")).toBeInTheDocument();
    const posted = backend.requestsFor("POST", "/api/sessions/s-1/messages");
    expect(posted).toHaveLength(2);
    expect(posted[0]?.body).toEqual({ prompt: "retry me" });
    expect(posted[1]?.body).toEqual({ prompt: "retry me" });
  });

  it("negative: 502 without a message uses the exit-3 dependency copy", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({ kind: "http", status: 502, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByText("Backend dependency failed (exit 3)."),
    ).toBeInTheDocument();
  });

  it("negative: 400 without message uses Bad input copy and unknown key mapping", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({ kind: "http", status: 400, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      (await screen.findAllByText("DEPENDENCY_ERROR: Bad input.")).length,
    ).toBeGreaterThan(0);
  });

  it("negative: 201 without a session body falls into the error card", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({ kind: "http", status: 201, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByText("Backend dependency failed (exit 3)."),
    ).toBeInTheDocument();
  });

  it("negative: 201 with a session that has no turns updates the route without an announcement", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({
      kind: "http",
      status: 201,
      data: { session: { id: "s-9", title: "Empty", turns: [] } },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(window.location.hash).toBe("#/sessions/s-9"));
    expect(screen.getByText("0 / 3 turns")).toBeInTheDocument();
    expect(screen.getByRole("status")).not.toHaveTextContent(
      /Turn 1 (complete|blocked|masked)/,
    );
  });

  it("negative: 404 during send shows Session not found", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.sendScript.push({ kind: "http", status: 404, data: {} });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    await userEvent.type(screen.getByLabelText("Prompt"), "gone");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Session not found")).toBeInTheDocument();
  });

  it("negative: network send failure shows offline banner, error card and keeps prompt", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({ kind: "network" });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "lost");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByText("Could not reach the local server."),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not reach the server",
    );
    expect(
      screen.getByText("Could not reach the local server."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Prompt")).toHaveValue("lost");
  });

  it("negative: blank form submit sends nothing", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    fireEvent.submit(document.getElementById("composer") as HTMLFormElement);
    expect(backend.requests.filter((item) => item.method === "POST")).toEqual(
      [],
    );
  });
});
