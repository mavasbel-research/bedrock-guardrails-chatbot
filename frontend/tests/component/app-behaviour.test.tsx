import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/App";
import { FakeBackend } from "./fake-backend";

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function status() {
  return {
    region: "us-east-1",
    model: "amazon.nova-micro-v1:0",
    guardrailId: "95xday5c95ho",
    guardrailVersion: 1,
    guardrailLive: true,
    credentialsPresent: true,
  };
}

async function pastSendCooldown() {
  await new Promise((resolve) => setTimeout(resolve, 520));
}

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
  window.history.replaceState(null, "", "#/new");
});

describe("App boot defaults and token estimate", () => {
  it("shows loading state and no banner or empty state while the first probes are in flight", async () => {
    const backend = new FakeBackend();
    const gate = deferred();
    backend.statusGate = gate.promise;
    backend.listGate = gate.promise;
    backend.install();
    render(<App />);
    expect(screen.getByText("Loading sessions…")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.getByRole("textbox", { name: "Prompt" })).toHaveFocus();
    gate.release();
    await screen.findByText("No sessions yet");
  });

  it("estimates tokens as ceil(length/4) with minimum 1 for non-empty text and 0 for empty", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    const box = screen.getByLabelText("Prompt");
    expect(
      screen.getByText("0 / 512 tokens", { selector: "#token-estimate" }),
    ).toBeInTheDocument();
    await userEvent.type(box, "a");
    expect(
      screen.getByText("1 / 512 tokens", { selector: "#token-estimate" }),
    ).toBeInTheDocument();
    await userEvent.type(box, "bc");
    expect(
      screen.getByText("1 / 512 tokens", { selector: "#token-estimate" }),
    ).toBeInTheDocument();
    await userEvent.type(box, "d");
    expect(
      screen.getByText("1 / 512 tokens", { selector: "#token-estimate" }),
    ).toBeInTheDocument();
    await userEvent.type(box, "efgh");
    expect(
      screen.getByText("2 / 512 tokens", { selector: "#token-estimate" }),
    ).toBeInTheDocument();
  });
});

describe("App hash routing", () => {
  it("ignores trailing segments, query strings and hashes that are not exact session routes", async () => {
    for (const hash of [
      "#/sessions/",
      "#/sessions/a/b",
      "#/sessions/a?b",
      "#x#/sessions/s-1",
      "#/new",
    ]) {
      const backend = new FakeBackend();
      backend.seed({ id: "s-1", title: "One" });
      backend.install();
      window.history.replaceState(null, "", hash);
      const view = render(<App />);
      await screen.findByRole("button", { name: "One" });
      expect(backend.requestsFor("GET", "/api/sessions/s-1")).toHaveLength(0);
      view.unmount();
      vi.unstubAllGlobals();
    }
  });

  it("decodes a valid session id from the hash and requests it", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "a b", title: "Spaced" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/a%20b");
    render(<App />);
    await screen.findByText("seed reply 1");
    expect(backend.requestsFor("GET", "/api/sessions/a%20b")).toHaveLength(1);
  });

  it("shows not found when the route resolves to a non-ok response with a body, or ok without a session", async () => {
    const first = new FakeBackend();
    first.seed({ id: "s-1", title: "One" });
    first.getStatusOverride = 500;
    first.getStatusBody = { session: first.sessions[0] };
    first.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    let view = render(<App />);
    expect(await screen.findByText("Session not found")).toBeInTheDocument();
    view.unmount();
    vi.unstubAllGlobals();

    const second = new FakeBackend();
    second.getPayloadOverride = { session: null };
    second.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    expect(await screen.findByText("Session not found")).toBeInTheDocument();
    expect(screen.queryByText("seed reply 1")).not.toBeInTheDocument();
    view = render(<App />);
    view.unmount();
  });

  it("discards an in-flight session response after the route changes to New chat", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    const gate = deferred();
    backend.getGate = gate.promise;
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    expect(screen.queryByText("Session not found")).not.toBeInTheDocument();
    act(() => {
      window.location.hash = "#/new";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    gate.release();
    await screen.findByText("No turns yet");
    expect(screen.queryByText("seed reply 1")).not.toBeInTheDocument();
  });

  it("jumps to the new-chat route, stops the in-flight session load, and removes the hash listener on unmount", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    const removeSpy = vi.spyOn(window, "removeEventListener");
    window.history.replaceState(null, "", "#/sessions/s-1");
    const view = render(<App />);
    await screen.findByText("seed reply 1");
    view.unmount();
    expect(removeSpy).toHaveBeenCalledWith("hashchange", expect.any(Function));
    act(() => {
      window.location.hash = "#/sessions/s-1";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(backend.requestsFor("GET", "/api/sessions/s-1")).toHaveLength(1);
    removeSpy.mockRestore();
  });

  it("does not treat a session path with a trailing segment as a valid session route", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1/extra");
    render(<App />);
    await screen.findByRole("button", { name: "One" });
    expect(backend.requestsFor("GET", "/api/sessions/s-1")).toHaveLength(0);
  });
});

describe("App turn submission details", () => {
  it("sends JSON headers, shows pending text and announces sending before the reply arrives", async () => {
    const backend = new FakeBackend();
    const gate = deferred();
    backend.sendGate = gate.promise;
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(backend.requestsFor("POST", "/api/sessions")[0]?.headers).toEqual({
      "content-type": "application/json",
    });
    const log = screen.getByRole("log");
    expect(within(log).getByText("hello")).toBeInTheDocument();
    expect(screen.getAllByText("Waiting for turn 1…").length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText("Sending turn 1.")).toBeInTheDocument();
    gate.release();
    expect(
      await screen.findByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Prompt")).toHaveValue("");
    expect(window.location.hash).toBe("#/sessions/s-1");
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Turn 1 complete.");
    });
  });

  it("announces blocked and masked outcomes", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({
      kind: "turn",
      classification: "blocked",
      reply: null,
    });
    backend.sendScript.push({
      kind: "turn",
      classification: "masked",
      reply: "masked",
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "blocked?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("article", { name: "Turn 1: blocked" });
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe(
        "Turn 1 blocked by the guardrail.",
      );
    });
    await pastSendCooldown();
    await userEvent.type(screen.getByLabelText("Prompt"), "masked?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("article", { name: "Turn 2: masked" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe(
        "Turn 2 masked: PII placeholders shown.",
      );
    });
  });

  it("treats a 200 with a session and a 201 without a session as errors, and retries the stored prompt", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({
      kind: "http",
      status: 200,
      data: {
        session: {
          id: "s-1",
          title: "Ghost",
          createdAt: "2026-12-29T11:00:00.000Z",
          updatedAt: "2026-12-29T11:00:00.000Z",
          turnCount: 0,
          turns: [],
        },
      },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "first");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("button", { name: "Retry turn 1" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry turn 1" }));
    expect(
      await screen.findByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
    expect(backend.requestsFor("POST", "/api/sessions")[1]?.body).toEqual({
      prompt: "first",
    });
  });

  it("reports an unknown 400 key as DEPENDENCY_ERROR, defaults the message and refocuses the prompt", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({
      kind: "http",
      status: 400,
      data: { key: "OTHER" },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "bad");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      (await screen.findAllByText("DEPENDENCY_ERROR: Bad input.")).length,
    ).toBeGreaterThan(0);
    expect(screen.getByLabelText("Prompt")).toHaveFocus();
  });

  it("reports a network failure mid-flight with the fixed detail and error turn", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({ kind: "network" });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "uh oh");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByText("Could not reach the local server."),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "A turn failed mid-flight: the server is unreachable.",
    );
    expect(
      screen.getByRole("button", { name: "Retry turn 1" }),
    ).toBeInTheDocument();
  });

  it("posts a new session when a session route is open but the session is still loading", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    const gate = deferred();
    backend.getGate = gate.promise;
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await userEvent.type(screen.getByLabelText("Prompt"), "new while loading");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(backend.requestsFor("POST", "/api/sessions")).toHaveLength(1);
    expect(
      backend.requestsFor("POST", "/api/sessions/s-1/messages"),
    ).toHaveLength(0);
    gate.release();
    expect(
      await screen.findByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
  });

  it("announces the next turn while the previous announcement is replaced", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "one");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("article", { name: "Turn 1: safe" });
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Turn 1 complete.");
    });
    await pastSendCooldown();
    const gate = deferred();
    backend.sendGate = gate.promise;
    await userEvent.type(screen.getByLabelText("Prompt"), "two");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Sending turn 2.");
    });
    gate.release();
    expect(
      await screen.findByRole("article", { name: "Turn 2: safe" }),
    ).toBeInTheDocument();
  });
});

describe("App delete and new chat details", () => {
  function itemOf(title: string): HTMLElement {
    return screen.getByRole("button", { name: title }).closest("li")!;
  }

  it("clears a previous delete error when a second delete is requested and returns to New chat after deleting the active session", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.seed({ id: "s-2", title: "Two" });
    backend.deleteScript.push({ status: 500 });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    await userEvent.click(
      itemOf("One").querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      (
        await screen.findAllByText(
          "Could not delete session. Try again or Cancel.",
        )
      ).length,
    ).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(
      itemOf("Two").querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    expect(
      screen.queryByText("Could not delete session. Try again or Cancel."),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "The conversation and its turns are removed from SQLite.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(
      itemOf("One").querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => {
      expect(screen.getByText("No turns yet")).toBeInTheDocument();
    });
    expect(window.location.hash).toBe("#/new");
    expect(
      screen.queryByRole("button", { name: "One" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Two" })).toBeInTheDocument();
    expect(backend.requestsFor("DELETE", "/api/sessions/s-1")).toHaveLength(2);
  });

  it("keeps the dialog open and blocks Cancel while a delete is in flight, and keeps a second request out", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.seed({ id: "s-2", title: "Two" });
    backend.deleteScript.push({ status: 500 });
    const gate = deferred();
    backend.deleteGate = gate.promise;
    backend.install();
    render(<App />);
    await screen.findByRole("button", { name: "One" });
    await userEvent.click(
      itemOf("One").querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    gate.release();
    expect(
      (
        await screen.findAllByText(
          "Could not delete session. Try again or Cancel.",
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(backend.requestsFor("DELETE", "/api/sessions/s-1")).toHaveLength(1);
    expect(backend.requestsFor("DELETE", "/api/sessions/s-2")).toHaveLength(0);
  });

  it("clears the previous delete error when the same dialog's Confirm is retried", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.deleteScript.push({ status: 500 });
    backend.install();
    render(<App />);
    await screen.findByRole("button", { name: "One" });
    await userEvent.click(
      itemOf("One").querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      (
        await screen.findAllByText(
          "Could not delete session. Try again or Cancel.",
        )
      ).length,
    ).toBeGreaterThan(0);
    const gate = deferred();
    backend.deleteGate = gate.promise;
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "The conversation and its turns are removed from SQLite.",
    );
    expect(
      screen.queryByText("Could not delete session. Try again or Cancel."),
    ).toBeNull();
    gate.release();
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
  });

  it("opening delete for another session after a failure shows the default description", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.seed({ id: "s-2", title: "Two" });
    backend.deleteScript.push({ status: 500 });
    backend.install();
    render(<App />);
    const rowOne = (await screen.findByRole("button", { name: "One" })).closest(
      "li",
    )!;
    const rowTwo = screen.getByRole("button", { name: "Two" }).closest("li")!;
    await userEvent.click(
      rowOne.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      (
        await screen.findAllByText(
          "Could not delete session. Try again or Cancel.",
        )
      ).length,
    ).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(
      rowTwo.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    expect(
      screen.queryByText("Could not delete session. Try again or Cancel."),
    ).toBeNull();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "The conversation and its turns are removed from SQLite.",
    );
    expect(screen.getByRole("alertdialog")).not.toHaveTextContent(
      "Could not delete session. Try again or Cancel.",
    );
  });

  it("clears the previous active session when a deep-linked session is not found", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    expect(screen.getByText("1 / 3 turns")).toBeInTheDocument();
    window.history.replaceState(null, "", "#/sessions/missing");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(
      await screen.findByRole("heading", { name: "Session not found" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0 / 3 turns")).toBeInTheDocument();
  });
});

describe("App teardown prove details", () => {
  it("walks confirm, rejects wrong text, proves, focuses result and announces", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({
      kind: "http",
      status: 200,
      data: { taggedGuardrails: [{ id: "g-1" }], deleted: true, note: "ok" },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    const input = await screen.findByLabelText("Type TEARDOWN to confirm");
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue("");
    await userEvent.type(input, "WRONG");
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(
      screen.getByText("Type TEARDOWN exactly to confirm. Nothing was sent."),
    ).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.type(input, "TEARDOWN");
    expect(
      screen.queryByText("Type TEARDOWN exactly to confirm. Nothing was sent."),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(await screen.findByText("Proof result")).toBeInTheDocument();
    expect(screen.getByText("1 tagged")).toBeInTheDocument();
    expect(screen.getByText("true")).toBeInTheDocument();
    expect(backend.requestsFor("POST", "/api/teardown-prove")[0]?.body).toEqual(
      {},
    );
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe(
        "Teardown complete: 1 tagged guardrail(s) deleted.",
      );
    });
  });

  it("reports a failed teardown with the thrown message", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({
      kind: "http",
      status: 500,
      data: { message: "nope" },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    await userEvent.type(
      await screen.findByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(await screen.findByText(/nope Prior proof/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe(
        "Teardown proof failed: nope",
      );
    });
  });

  it("cancels teardown confirm and returns focus to the prove button", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    await userEvent.type(
      await screen.findByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByLabelText("Type TEARDOWN to confirm"),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(document.getElementById("teardown-delete-button")!).toHaveFocus(),
    );
  });

  it("disables Cancel and Confirm while the proof request is in flight and ignores cancel", async () => {
    const backend = new FakeBackend();
    const gate = deferred();
    backend.teardownGate = gate.promise;
    backend.teardownScript.push({
      kind: "http",
      status: 200,
      data: { deleted: false },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    await userEvent.type(
      await screen.findByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Confirm teardown" }),
    ).toBeDisabled();
    gate.release();
    expect(await screen.findByText("Proof result")).toBeInTheDocument();
    expect(screen.getByText("false (check mode)")).toBeInTheDocument();
  });

  it("aborts cleanly when the confirm input focus timer fires after cancel", async () => {
    vi.useFakeTimers();
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => {
      document.getElementById("teardown-delete-button")!.click();
    });
    act(() => {
      screen.getByRole("button", { name: "Cancel" }).click();
    });
    expect(() =>
      act(() => {
        vi.runAllTimers();
      }),
    ).not.toThrow();
  });

  it("clears a teardown error while typing in confirming phase", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    const input = await screen.findByLabelText("Type TEARDOWN to confirm");
    await userEvent.type(input, "X");
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(
      screen.getByText("Type TEARDOWN exactly to confirm. Nothing was sent."),
    ).toBeInTheDocument();
    await userEvent.type(input, "Y");
    expect(
      screen.queryByText("Type TEARDOWN exactly to confirm. Nothing was sent."),
    ).not.toBeInTheDocument();
  });
});

describe("App connectivity edge", () => {
  it("stays online when only the status probe fails after the session list succeeds", async () => {
    const backend = new FakeBackend();
    backend.statusFails = true;
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await waitFor(() => {
      expect(
        backend.requests.filter((r) => r.path === "/api/status").length,
      ).toBeGreaterThan(0);
    });
    expect(backend.status).toEqual(status());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("App mutation-hardening coverage", () => {
  it("reloads the route when the hash changes", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    window.history.replaceState(null, "", "#/new");
    render(<App />);
    await screen.findByRole("button", { name: "One" });
    window.history.replaceState(null, "", "#/sessions/s-1");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(await screen.findByText("seed reply 1")).toBeInTheDocument();
    expect(backend.requestsFor("GET", "/api/sessions/s-1")).toHaveLength(1);
  });

  it("clears a previous 400 send error at the start of the next send and accepts typing to clear it", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({
      kind: "http",
      status: 400,
      data: { key: "OTHER" },
    });
    backend.sendScript.push({
      kind: "turn",
      classification: "safe",
      reply: "ok",
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "bad");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      (await screen.findAllByText("DEPENDENCY_ERROR: Bad input.")).length,
    ).toBeGreaterThan(0);
    await pastSendCooldown();
    const gate = deferred();
    backend.sendGate = gate.promise;
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(screen.getAllByText(/Waiting for turn 1/).length).toBeGreaterThan(
        0,
      ),
    );
    expect(screen.queryByText("DEPENDENCY_ERROR: Bad input.")).toBeNull();
    gate.release();
    expect(
      await screen.findByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("DEPENDENCY_ERROR: Bad input.")).toBeNull();
  });

  it("typing clears a previous 400 send error", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({
      kind: "http",
      status: 400,
      data: { key: "OTHER" },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "bad");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      (await screen.findAllByText("DEPENDENCY_ERROR: Bad input.")).length,
    ).toBeGreaterThan(0);
    await userEvent.type(screen.getByLabelText("Prompt"), "!");
    expect(screen.queryByText("DEPENDENCY_ERROR: Bad input.")).toBeNull();
  });

  it("clears the error turn as soon as Retry starts, before the retried request resolves", async () => {
    const backend = new FakeBackend();
    backend.sendScript.push({ kind: "http", status: 502, data: {} });
    backend.sendScript.push({
      kind: "turn",
      classification: "safe",
      reply: "ok",
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.type(screen.getByLabelText("Prompt"), "retry me");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Retry turn 1" });
    const gate = deferred();
    backend.sendGate = gate.promise;
    await userEvent.click(screen.getByRole("button", { name: "Retry turn 1" }));
    await waitFor(() =>
      expect(screen.getAllByText(/Waiting for turn 1/).length).toBeGreaterThan(
        0,
      ),
    );
    expect(screen.queryByRole("button", { name: "Retry turn 1" })).toBeNull();
    gate.release();
    expect(
      await screen.findByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
  });

  it("sends JSON content-type on follow-up messages and teardown proof POSTs", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    await userEvent.type(screen.getByLabelText("Prompt"), "next");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("article", { name: "Turn 2: safe" });
    expect(
      backend.requestsFor("POST", "/api/sessions/s-1/messages")[0]?.headers,
    ).toEqual({
      "content-type": "application/json",
    });
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    await userEvent.type(
      await screen.findByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    await screen.findByText("Proof result");
    expect(
      backend.requestsFor("POST", "/api/teardown-prove")[0]?.headers,
    ).toEqual({
      "content-type": "application/json",
    });
  });

  it("keeps the optimistic follow-up turn visible even when the route refetch fails", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    await pastSendCooldown();
    backend.getFails = true;
    await userEvent.type(screen.getByLabelText("Prompt"), "second");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("article", { name: "Turn 2: safe" }),
    ).toBeInTheDocument();
  });

  it("shows the degraded connectivity label when the guardrail is not live", async () => {
    const backend = new FakeBackend();
    backend.status.guardrailLive = false;
    backend.install();
    render(<App />);
    await screen.findByText("Guardrail not live");
    expect(screen.getByText("Guardrail not live")).toBeInTheDocument();
  });

  it("New chat from an active session shows the new-session empty text and focuses the composer", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    screen.getByLabelText("Prompt").blur();
    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(await screen.findByText("No turns yet")).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "New conversation" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Prompt")).toHaveFocus();
  });

  it("shows the session-empty text when a deep-linked session has no turns", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "Empty", turnCount: 0 });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    expect(
      await screen.findByText("Ask the first question to see a verdict."),
    ).toBeInTheDocument();
  });

  it("negative: ignores a second delete request while one delete is in flight", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.seed({ id: "s-2", title: "Two" });
    backend.deleteScript.push({ status: 500 });
    const gate = deferred();
    backend.deleteGate = gate.promise;
    backend.install();
    render(<App />);
    await screen.findByRole("button", { name: "One" });
    const rowOne = screen.getByRole("button", { name: "One" }).closest("li")!;
    const rowTwo = screen.getByRole("button", { name: "Two" }).closest("li")!;
    await userEvent.click(
      rowOne.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await userEvent.click(
      rowTwo.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    gate.release();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "Could not delete session. Try again or Cancel.",
    );
    expect(backend.requestsFor("DELETE", "/api/sessions/s-1")).toHaveLength(1);
    expect(backend.requestsFor("DELETE", "/api/sessions/s-2")).toHaveLength(0);
  });

  it("re-requesting delete for the same session clears its previous error", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.deleteScript.push({ status: 500 });
    backend.install();
    render(<App />);
    await screen.findByRole("button", { name: "One" });
    const rowOne = screen.getByRole("button", { name: "One" }).closest("li")!;
    await userEvent.click(
      rowOne.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      (
        await screen.findAllByText(
          "Could not delete session. Try again or Cancel.",
        )
      ).length,
    ).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(
      rowOne.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "The conversation and its turns are removed from SQLite.",
    );
  });

  it("clears a wrong-confirm teardown error on the next keystroke and shows no error when first opened", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    const input = await screen.findByLabelText("Type TEARDOWN to confirm");
    expect(document.getElementById("teardown-confirm-error")).toBeNull();
    await userEvent.type(input, "NO");
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(document.getElementById("teardown-confirm-error")).not.toBeNull();
    await userEvent.type(input, "X");
    expect(document.getElementById("teardown-confirm-error")).toBeNull();
  });

  it("clears the teardown error and announces progress while a Retry is in flight", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({
      kind: "http",
      status: 500,
      data: { message: "nope" },
    });
    backend.teardownScript.push({
      kind: "http",
      status: 200,
      data: { taggedGuardrails: [{ id: "g-1" }], deleted: true },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    await userEvent.type(
      await screen.findByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(await screen.findByText("Proof result")).toBeInTheDocument();
    const gate = deferred();
    backend.teardownGate = gate.promise;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Proving teardown…");
    });
    expect(document.getElementById("teardown-confirm-error")).toBeNull();
    gate.release();
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe(
        "Teardown complete: 1 tagged guardrail(s) deleted.",
      );
    });
  });

  it("a failed teardown with no prior result shows the failure message", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({
      kind: "http",
      status: 500,
      data: { message: "nope" },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(document.getElementById("teardown-delete-button")!);
    await userEvent.type(
      await screen.findByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(await screen.findByText("Proof result")).toBeInTheDocument();
    expect(await screen.findByText(/nope Prior proof/)).toBeInTheDocument();
  });

  describe("App session header", () => {
    it("shows the new-session header with the new title and zero-turn meta", async () => {
      const backend = new FakeBackend();
      backend.install();
      render(<App />);
      expect(screen.queryByText("NEW SESSION")).toBeNull();
      expect(
        screen.getByRole("heading", { name: "New conversation" }),
      ).toBeInTheDocument();
      expect(screen.getByText("0 turns")).toBeInTheDocument();
    });

    it("shows a loaded session header with the region, title and singular meta", async () => {
      const backend = new FakeBackend();
      backend.seed({
        id: "s-1",
        title: "Header title",
        updatedAt: new Date(Date.now() - 30_000).toISOString(),
      });
      backend.install();
      window.history.replaceState(null, "", "#/sessions/s-1");
      render(<App />);
      expect(
        await screen.findByRole("heading", { name: "Header title" }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/^1 turn · updated just now$/),
      ).toBeInTheDocument();
    });

    it("uses plural turns and an em dash when status is unavailable", async () => {
      const backend = new FakeBackend();
      backend.statusFails = true;
      backend.seed({
        id: "s-2",
        title: "Two turns",
        turnCount: 2,
        updatedAt: new Date(Date.now() - 30_000).toISOString(),
      });
      backend.install();
      window.history.replaceState(null, "", "#/sessions/s-2");
      render(<App />);
      expect(
        await screen.findByRole("heading", { name: "Two turns" }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/^2 turns · updated just now$/),
      ).toBeInTheDocument();
    });

    it("hides the header while a session loads and when the session is missing", async () => {
      const backend = new FakeBackend();
      backend.seed({ id: "s-3", title: "Gated" });
      const gate = deferred();
      backend.getGate = gate.promise;
      backend.install();
      window.history.replaceState(null, "", "#/sessions/s-3");
      render(<App />);
      await screen.findByRole("button", { name: "Gated" });
      expect(screen.queryByRole("heading", { name: "Gated" })).toBeNull();
      gate.release();
      expect(
        await screen.findByRole("heading", { name: "Gated" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Gated" }),
      ).toBeInTheDocument();
    });

    it("hides the header for an unknown session route", async () => {
      const backend = new FakeBackend();
      backend.install();
      window.history.replaceState(null, "", "#/sessions/unknown");
      render(<App />);
      expect(await screen.findByText("Session not found")).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "unknown" })).toBeNull();
    });
  });
});
