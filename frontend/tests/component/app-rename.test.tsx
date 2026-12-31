import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App, replaceActiveSession } from "../../src/App";
import type { SessionDetail } from "../../src/api";
import { FakeBackend } from "./fake-backend";

async function renameOpenTo(current: string, title: string) {
  const nav = screen.getByRole("navigation", { name: "Sessions" });
  const row = within(nav).getByText(current).closest("li")!;
  await userEvent.click(
    within(row).getByRole("button", { name: "Rename session" }),
  );
  const input = screen.getByLabelText("Session title");
  await userEvent.clear(input);
  await userEvent.type(input, title);
  await userEvent.click(screen.getByRole("button", { name: "Save title" }));
}

describe("F-C11 session rename", () => {
  it("replaces only the active session with a matching id", () => {
    const existing = { id: "s-1", title: "One" } as SessionDetail;
    const renamed = { id: "s-1", title: "Renamed" } as SessionDetail;
    const other = { id: "s-2", title: "Two" } as SessionDetail;
    expect(replaceActiveSession(existing, "s-1", renamed)).toBe(renamed);
    expect(replaceActiveSession(existing, "s-2", renamed)).toBe(existing);
    expect(replaceActiveSession(other, "s-1", renamed)).toBe(other);
    expect(replaceActiveSession(null, "s-1", renamed)).toBeNull();
  });

  it("renames the active session via PATCH and updates the sidebar title", async () => {
    const backend = new FakeBackend();
    const existing = backend.seed({ id: "s-1", title: "One" });
    backend.renameScript.push({
      kind: "http",
      status: 200,
      data: {
        session: { ...existing, title: "Renamed active" },
      },
    });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    await renameOpenTo("One", "Renamed active");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Renamed active" }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("heading", { name: "Renamed active" }),
    ).toBeInTheDocument();
    const patch = backend.requestsFor("PATCH", "/api/sessions/s-1");
    expect(patch).toHaveLength(1);
    expect(patch[0]?.body).toEqual({ title: "Renamed active" });
    expect(patch[0]?.headers).toEqual({ "content-type": "application/json" });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Session renamed."),
    );
  });

  it("renames an inactive session from the new-chat route", async () => {
    const backend = new FakeBackend();
    const one = backend.seed({ id: "s-1", title: "One" });
    backend.seed({ id: "s-2", title: "Two" });
    backend.renameScript.push({
      kind: "http",
      status: 200,
      data: {
        session: { ...one, title: "Renamed inactive" },
      },
    });
    backend.install();
    render(<App />);
    await screen.findByText("Two");
    await renameOpenTo("One", "Renamed inactive");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Renamed inactive" }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("heading", { name: "New conversation" }),
    ).toBeInTheDocument();
  });

  it("negative: a non-200 response keeps the editor open with an alert", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.renameScript.push({
      kind: "http",
      status: 404,
      data: { message: "missing" },
    });
    backend.install();
    render(<App />);
    await screen.findByText("One");
    await renameOpenTo("One", "Nope");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not rename session. Try again.",
    );
    expect(screen.getByLabelText("Session title")).toBeInTheDocument();
  });

  it("negative: a 200 response without a session keeps the editor open", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.renameScript.push({ kind: "http", status: 200, data: {} });
    backend.install();
    render(<App />);
    await screen.findByText("One");
    await renameOpenTo("One", "Nope");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not rename session. Try again.",
    );
  });

  it("negative: a non-200 response with a session body is still rejected", async () => {
    const backend = new FakeBackend();
    const existing = backend.seed({ id: "s-1", title: "One" });
    backend.renameScript.push({
      kind: "http",
      status: 500,
      data: { session: { ...existing, title: "Should not save" } },
    });
    backend.install();
    render(<App />);
    await screen.findByText("One");
    await renameOpenTo("One", "Nope");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not rename session. Try again.",
    );
    expect(screen.queryByText("Should not save")).not.toBeInTheDocument();
  });

  it("negative: a network failure keeps the editor open with an alert", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.renameScript.push({ kind: "network" });
    backend.install();
    render(<App />);
    await screen.findByText("One");
    await renameOpenTo("One", "Nope");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not rename session. Try again.",
    );
  });
});
