import {
  render,
  screen,
  waitFor,
  within as withinDialog,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../src/App";
import { FakeBackend } from "./fake-backend";

function dialog(): HTMLElement {
  return screen.getByRole("alertdialog");
}

describe("F-C06 delete confirm, cancel, confirm and failure", () => {
  it("opening Delete shows the AlertDialog; Escape cancels and sends no DELETE", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    render(<App />);
    const item = (await screen.findByRole("button", { name: "One" })).closest(
      "li",
    )!;
    await userEvent.click(
      item.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    expect(dialog()).toHaveTextContent("Delete this session?");
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "One" })).toBeInTheDocument();
    expect(backend.requestsFor("DELETE", "/api/sessions/s-1")).toHaveLength(0);
  });

  it("confirm DELETE removes the active item, resets route to #/new and clears composer", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    const item = screen.getByRole("button", { name: "One" }).closest("li")!;
    await userEvent.click(
      item.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(screen.getByText("No sessions yet")).toBeInTheDocument(),
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(window.location.hash).toBe("#/new");
    expect(
      await screen.findByRole("heading", { name: "New conversation" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("seed reply 1")).not.toBeInTheDocument();
    expect(backend.requestsFor("DELETE", "/api/sessions/s-1")).toHaveLength(1);
    expect(screen.getByText("No turns yet")).toBeInTheDocument();
  });

  it("negative: 502 shows the row error and keeps the item and dialog", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.deleteScript.push({ status: 502, data: { message: "nope" } });
    backend.install();
    render(<App />);
    const item = (await screen.findByRole("button", { name: "One" })).closest(
      "li",
    )!;
    await userEvent.click(
      item.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      await waitFor(() =>
        withinDialog(dialog()).getByText(
          "Could not delete session. Try again or Cancel.",
        ),
      ),
    ).toBeVisible();
    expect(screen.getByText("One")).toBeInTheDocument();
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeInTheDocument();
  });

  it("negative: network failure shows the same row error", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.deleteScript.push("network");
    backend.install();
    render(<App />);
    const item = (await screen.findByRole("button", { name: "One" })).closest(
      "li",
    )!;
    await userEvent.click(
      item.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      await waitFor(() =>
        withinDialog(dialog()).getByText(
          "Could not delete session. Try again or Cancel.",
        ),
      ),
    ).toBeVisible();
  });

  it("404 on DELETE is treated as already deleted", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.deleteScript.push({ status: 404 });
    backend.install();
    render(<App />);
    const item = (await screen.findByRole("button", { name: "One" })).closest(
      "li",
    )!;
    await userEvent.click(
      item.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(screen.getByText("No sessions yet")).toBeInTheDocument(),
    );
  });

  it("deleting a non-active session keeps the active session and route", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.seed({ id: "s-2", title: "Two" });
    backend.install();
    window.history.replaceState(null, "", "#/sessions/s-1");
    render(<App />);
    await screen.findByText("seed reply 1");
    const two = screen.getByRole("button", { name: "Two" }).closest("li")!;
    await userEvent.click(
      two.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Two" }),
      ).not.toBeInTheDocument(),
    );
    expect(window.location.hash).toBe("#/sessions/s-1");
    expect(screen.getByText("seed reply 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "One" })).toBeInTheDocument();
  });

  it("negative: while a delete is in flight, Cancel, Escape and other Delete requests are ignored", async () => {
    const backend = new FakeBackend();
    backend.seed({ id: "s-1", title: "One" });
    backend.seed({ id: "s-2", title: "Two" });
    let release: () => void = () => {};
    backend.deleteGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    backend.install();
    render(<App />);
    const one = (await screen.findByRole("button", { name: "One" })).closest(
      "li",
    )!;
    await userEvent.click(
      one.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const within = withinDialog(dialog());
    expect(within.getByRole("button", { name: "Deleting…" })).toBeDisabled();
    expect(within.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(dialog()).toBeInTheDocument();
    const two = screen.getByText("Two").closest("li")!;
    await userEvent.click(
      two.querySelector("button[aria-label='Delete']") as HTMLElement,
    );
    expect(backend.requestsFor("DELETE", "/api/sessions/s-1")).toHaveLength(1);
    expect(backend.requestsFor("DELETE", "/api/sessions/s-2")).toHaveLength(0);
    release();
    await waitFor(() =>
      expect(screen.queryByText("One")).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Two" })).toBeInTheDocument();
  });
});
