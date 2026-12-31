import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../src/App";
import { FakeBackend } from "./fake-backend";

describe("F-C08 offline probe with draft and open transcript", () => {
  it("offline probe/list failure keeps banner, preserves draft and transcript, disables Send/Delete, and Retry reconnects", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "Existing" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    await userEvent.type(screen.getByLabelText("Prompt"), "keep this draft");
    backend.sendScript.push({ kind: "network" });
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not reach the server",
    );
    backend.statusFails = true;
    backend.listFails = true;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        /Could not reach the local server at \/api\/status\./,
      ),
    );
    expect(screen.getAllByText("Guardrail offline").length).toBeGreaterThan(0);
    expect(screen.getByText("seed reply 1")).toBeInTheDocument();
    expect(screen.getByLabelText("Prompt")).toHaveValue("keep this draft");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(
      screen.getAllByText("Offline — sending disabled").length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("listitem").querySelector("button[aria-label=Delete]")!,
    ).toBeDisabled();
    expect(screen.getByText("Offline — deleting disabled")).toBeInTheDocument();
    backend.listFails = false;
    backend.statusFails = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
    expect(screen.getAllByText("Guardrail live").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Prompt")).toHaveValue("keep this draft");
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
  });

  it("negative: boot failure shows offline and preserves the draft", async () => {
    const backend = new FakeBackend();
    backend.statusFails = true;
    backend.listFails = true;
    backend.install();
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not reach the server",
    );
    expect(
      screen.getByText(/Typed text and turn history are preserved\./),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Prompt")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});

describe("offline and degraded status branches", () => {
  it("negative: list HTTP error is treated as offline", async () => {
    const backend = new FakeBackend();
    backend.listStatus = 500;
    backend.install();
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not reach the server",
    );
    expect(
      screen.getByText(/Could not reach the local server\. Typed text/),
    ).toBeInTheDocument();
  });

  it("negative: status probe HTTP 0 leaves status unloaded while list success stays online", async () => {
    const backend = new FakeBackend();
    backend.statusStatus = 0;
    backend.listPayload = {};
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    expect(screen.getByText("loading…")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("— · v—")).toBeInTheDocument();
    expect(screen.getByText("Guardrail live")).toBeInTheDocument();
  });

  it("degraded guardrail status renders the degraded connectivity label", async () => {
    const backend = new FakeBackend({
      status: {
        credentialsPresent: true,
        guardrailLive: false,
        model: "amazon.nova-micro-v1:0",
        guardrailId: "g-1",
        guardrailVersion: 1,
        region: "us-east-1",
      },
    });
    backend.install();
    render(<App />);
    expect(await screen.findByText("Guardrail not live")).toBeInTheDocument();
  });

  it("negative: session load network failure sets offline and detail", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.getFails = true;
    let release: () => void = () => {};
    backend.getGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    backend.install();
    window.history.replaceState(null, "", "/");
    render(<App />);
    await screen.findByText("One");
    window.history.replaceState(null, "", "#/sessions/s-1");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    release();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not reach the local server while opening the session.",
    );
    expect(screen.getAllByText("Guardrail offline").length).toBeGreaterThan(0);
  });

  it("negative: cancelled session load does not overwrite the new route", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    let release: () => void = () => {};
    backend.getGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("One");
    await userEvent.click(
      screen.getAllByRole("button", { name: "New chat" })[0]!,
    );
    release();
    await waitFor(() =>
      expect(screen.queryByText("seed reply 1")).not.toBeInTheDocument(),
    );
    expect(window.location.hash).toBe("#/new");
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });
});
