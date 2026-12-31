import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../src/App";
import { FakeBackend } from "./fake-backend";

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe("F-C10 Check resources", () => {
  it("checks GET /api/resources without deleting and shows the check-mode proof", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(await screen.findByText("Proof result")).toBeInTheDocument();
    expect(screen.getByText("1 tagged")).toBeInTheDocument();
    expect(screen.getByText("95xday5c95ho")).toBeInTheDocument();
    expect(screen.getByText("false (check mode)")).toBeInTheDocument();
    expect(backend.requestsFor("GET", "/api/resources")).toHaveLength(1);
    expect(backend.requestsFor("POST", "/api/teardown-prove")).toHaveLength(0);
    expect(
      screen.getByRole("button", { name: "Check again" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(document.getElementById("teardown-result-heading")).toHaveFocus(),
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Resource check complete: 1 tagged guardrail(s) live.",
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Proof result")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Check resources" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(document.getElementById("teardown-delete-button")).toHaveFocus(),
    );
  });

  it("shows checking progress while GET /api/resources is in flight", async () => {
    const backend = new FakeBackend();
    const gate = deferred();
    backend.resourcesGate = gate.promise;
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(document.getElementById("teardown-checking")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(
      screen.getByText(
        "Inspecting tagged experiment resources without deleting anything.",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Checking resources…",
      ),
    );

    gate.release();
    expect(await screen.findByText("Proof result")).toBeInTheDocument();
  });

  it("Check again re-checks and can render a check after a teardown proof", async () => {
    const backend = new FakeBackend();
    backend.resourcesScript.push({
      kind: "http",
      status: 200,
      data: {
        taggedGuardrails: [{ arn: "arn:aws:bedrock:::guardrail/g-2" }],
        deleted: false,
      },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(
      await screen.findByText("arn:aws:bedrock:::guardrail/g-2"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() =>
      expect(backend.requestsFor("GET", "/api/resources")).toHaveLength(2),
    );
  });

  it("negative: a 502 with a message shows the failed phase and keeps check-again available", async () => {
    const backend = new FakeBackend();
    backend.resourcesScript.push({
      kind: "http",
      status: 502,
      data: { message: "Resource check failed." },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(
      await screen.findByText(
        "Resource check failed. Prior proof (if any) is kept.",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Resource check failed: Resource check failed.",
      ),
    );
    const again = screen.getByRole("button", { name: "Check again" });
    expect(again).toBeInTheDocument();
    backend.resourcesScript.push({ kind: "http", status: 200, data: {} });
    await userEvent.click(again);
    await waitFor(() =>
      expect(backend.requestsFor("GET", "/api/resources")).toHaveLength(2),
    );
    expect(backend.requestsFor("POST", "/api/teardown-prove")).toHaveLength(0);
  });

  it("negative: a 502 without a message uses the exit-3 fallback", async () => {
    const backend = new FakeBackend();
    backend.resourcesScript.push({ kind: "http", status: 502, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(
      await screen.findByText(
        "Resource check failed (exit 3). Prior proof (if any) is kept.",
      ),
    ).toBeInTheDocument();
  });

  it("negative: a network failure surfaces the thrown message", async () => {
    const backend = new FakeBackend();
    backend.resourcesScript.push({ kind: "network" });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(
      await screen.findByText(
        "resources network Prior proof (if any) is kept.",
      ),
    ).toBeInTheDocument();
  });

  it("negative: a non-Error rejection uses the generic resource-check message", async () => {
    const backend = new FakeBackend();
    backend.resourcesScript.push({ kind: "reject-string" });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(
      await screen.findByText(
        "Resource check failed. Prior proof (if any) is kept.",
      ),
    ).toBeInTheDocument();
  });

  it("shows deleted true when the check response reports deletion and still re-checks", async () => {
    const backend = new FakeBackend();
    backend.resourcesScript.push({
      kind: "http",
      status: 200,
      data: { taggedGuardrails: [], deleted: true },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(await screen.findByText("true")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() =>
      expect(backend.requestsFor("GET", "/api/resources")).toHaveLength(2),
    );
    expect(backend.requestsFor("POST", "/api/teardown-prove")).toHaveLength(0);
  });

  it("defaults a successful response with missing fields to zero tagged and check mode", async () => {
    const backend = new FakeBackend();
    backend.resourcesScript.push({ kind: "http", status: 200, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await userEvent.click(
      screen.getByRole("button", { name: "Check resources" }),
    );
    expect(await screen.findByText("0 tagged")).toBeInTheDocument();
    expect(screen.getByText("(none)")).toBeInTheDocument();
    expect(screen.getByText("false (check mode)")).toBeInTheDocument();
  });
});
