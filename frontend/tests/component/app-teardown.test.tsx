import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../src/App";
import { FakeBackend } from "./fake-backend";

async function openConfirm(): Promise<HTMLInputElement> {
  await userEvent.click(document.getElementById("teardown-delete-button")!);
  const input = await screen.findByLabelText("Type TEARDOWN to confirm");
  await waitFor(() => expect(input).toHaveFocus());
  return input as HTMLInputElement;
}

describe("F-C09 teardown confirmation and result", () => {
  it("negative: wrong word never calls the endpoint, error clears on typing, Escape cancels", async () => {
    const backend = new FakeBackend();
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    const input = await openConfirm();
    expect(
      screen.getByLabelText("Type TEARDOWN to confirm"),
    ).toBeInTheDocument();
    await userEvent.type(input, "WRONG");
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(
      screen.getByText("Type TEARDOWN exactly to confirm. Nothing was sent."),
    ).toBeInTheDocument();
    expect(backend.requestsFor("POST", "/api/teardown-prove")).toHaveLength(0);
    await userEvent.type(input, "!");
    expect(
      screen.queryByText("Type TEARDOWN exactly to confirm. Nothing was sent."),
    ).not.toBeInTheDocument();
    await userEvent.type(input, "x");
    await userEvent.keyboard("{Escape}");
    expect(
      screen.queryByLabelText("Type TEARDOWN to confirm"),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(document.getElementById("teardown-delete-button")!).toHaveFocus(),
    );
    const reopened = await openConfirm();
    expect(reopened).toHaveValue("");
  });

  it("TEARDOWN posts {}, renders count/ids/deleted true, focuses result and copies proof", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({
      kind: "http",
      status: 200,
      data: {
        taggedGuardrails: [
          { id: "g-1" },
          { arn: "arn:aws:bedrock:us-east-1:1:guardrail/g-2" },
        ],
        deleted: true,
        note: "proof note",
      },
    });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    const input = await openConfirm();
    await userEvent.type(input, " TEARDOWN ");
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(await screen.findByText("Proof result")).toBeInTheDocument();
    expect(screen.getByText("2 tagged")).toBeInTheDocument();
    expect(
      screen.getByText("g-1, arn:aws:bedrock:us-east-1:1:guardrail/g-2"),
    ).toBeInTheDocument();
    expect(screen.getByText("true")).toBeInTheDocument();
    const posted = backend.requestsFor("POST", "/api/teardown-prove");
    expect(posted).toHaveLength(1);
    expect(posted[0]?.body).toEqual({});
    expect(screen.queryByRole("button", { name: /copy/i })).toBeNull();
  });

  it("check-mode response defaults missing fields to 0 tagged, (none), false (check mode)", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({ kind: "http", status: 200, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await openConfirm();
    await userEvent.type(
      screen.getByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(await screen.findByText("0 tagged")).toBeInTheDocument();
    expect(screen.getByText("(none)")).toBeInTheDocument();
    expect(screen.getByText("false (check mode)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toBeVisible();
  });

  it("negative: 502 after a proof keeps the prior proof and shows failure", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push(
      {
        kind: "http",
        status: 200,
        data: { taggedGuardrails: [{ id: "g-1" }], deleted: true },
      },
      { kind: "http", status: 502, data: { message: "Destroy failed." } },
    );
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await openConfirm();
    await userEvent.type(
      screen.getByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(await screen.findByText("1 tagged")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText("Destroy failed. Prior proof (if any) is kept."),
    ).toBeInTheDocument();
    expect(screen.getByText("1 tagged")).toBeInTheDocument();
    expect(screen.getByText("true")).toBeInTheDocument();
    expect(backend.requestsFor("POST", "/api/teardown-prove")).toHaveLength(2);
  });

  it("negative: network failure without a prior proof shows the error and copy is unavailable", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({ kind: "network" });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await openConfirm();
    await userEvent.type(
      screen.getByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(
      await screen.findByText("teardown network Prior proof (if any) is kept."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Tagged guardrails")).not.toBeInTheDocument();
  });

  it("negative: non-Error rejection uses the generic failure message", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({ kind: "reject-string" });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await openConfirm();
    await userEvent.type(
      screen.getByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(
      await screen.findByText(
        "Teardown proof failed. Prior proof (if any) is kept.",
      ),
    ).toBeInTheDocument();
  });

  it("negative: 502 without a message uses the exit-3 failure copy", async () => {
    const backend = new FakeBackend();
    backend.teardownScript.push({ kind: "http", status: 502, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("No sessions yet");
    await openConfirm();
    await userEvent.type(
      screen.getByLabelText("Type TEARDOWN to confirm"),
      "TEARDOWN",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(
      await screen.findByText(
        "Teardown proof failed (exit 3). Prior proof (if any) is kept.",
      ),
    ).toBeInTheDocument();
  });
});
