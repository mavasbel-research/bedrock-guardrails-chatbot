import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  SessionSidebar,
  type SessionSidebarProps,
} from "../../src/components/SessionSidebar";
import type { SessionSummary } from "../../src/api";

function session(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: "s-1",
    title: "First session",
    createdAt: "2026-12-29T11:00:00.000Z",
    updatedAt: "2026-12-29T11:59:30.000Z",
    turnCount: 1,
    ...overrides,
  };
}

function props(
  overrides: Partial<SessionSidebarProps> = {},
): SessionSidebarProps {
  return {
    sessions: [session()],
    activeId: null,
    loading: false,
    offline: false,
    deletingId: null,
    deleteError: null,
    onSelect: vi.fn(),
    onNewChat: vi.fn(),
    onDeleteRequest: vi.fn(),
    onRename: vi.fn(async () => null),
    onToggleTheme: vi.fn(),
    ...overrides,
  };
}

describe("F-U07 SessionSidebar", () => {
  it("shows No sessions yet when the list is empty, not a blank sidebar", () => {
    render(<SessionSidebar {...props({ sessions: [] })} />);
    expect(screen.getByText("No sessions yet")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Sessions" }),
    ).toBeInTheDocument();
  });

  it("negative: loading state shows Loading sessions and aria-busy", () => {
    render(<SessionSidebar {...props({ loading: true })} />);
    expect(screen.getByText("Loading sessions…")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.queryByText("No sessions yet")).not.toBeInTheDocument();
  });

  it("marks the active item with aria-current and formats relative times", () => {
    vi.spyOn(Date, "now").mockReturnValue(
      Date.parse("2026-12-29T12:00:00.000Z"),
    );
    const sessions = [
      session({
        id: "s-just",
        title: "Just now",
        updatedAt: "2026-12-29T11:59:40.000Z",
      }),
      session({
        id: "s-min",
        title: "Minutes",
        updatedAt: "2026-12-29T11:55:00.000Z",
        turnCount: 2,
      }),
      session({
        id: "s-hour",
        title: "Hours",
        updatedAt: "2026-12-29T10:00:00.000Z",
      }),
      session({
        id: "s-day",
        title: "Days",
        updatedAt: "2026-12-26T12:00:00.000Z",
      }),
      session({ id: "s-bad", title: "Bad time", updatedAt: "not-a-date" }),
      session({
        id: "s-future",
        title: "Future",
        updatedAt: "2026-12-30T00:00:00.000Z",
      }),
    ];
    render(<SessionSidebar {...props({ sessions, activeId: "s-min" })} />);
    const active = screen.getByText("Minutes").closest("li");
    expect(active).toHaveAttribute("aria-current", "true");
    expect(screen.getAllByText("1 turn · just now")).toHaveLength(2);
    expect(screen.getByText("2 turns · 5m ago")).toBeInTheDocument();
    expect(screen.getByText("1 turn · 2h ago")).toBeInTheDocument();
    expect(screen.getByText("1 turn · 3d ago")).toBeInTheDocument();
    expect(screen.getByText("1 turn · unknown time")).toBeInTheDocument();
  });

  it("formats exact relative-time boundaries as minutes, hours and days", () => {
    vi.spyOn(Date, "now").mockReturnValue(
      Date.parse("2026-12-29T12:00:00.000Z"),
    );
    const sessions = [
      session({
        id: "s-60",
        title: "Sixty",
        updatedAt: "2026-12-29T11:59:00.000Z",
      }),
      session({
        id: "s-3600",
        title: "Hour",
        updatedAt: "2026-12-29T11:00:00.000Z",
      }),
      session({
        id: "s-86400",
        title: "Day",
        updatedAt: "2026-12-28T12:00:00.000Z",
      }),
    ];
    render(<SessionSidebar {...props({ sessions })} />);
    expect(screen.getByText("1 turn · 1m ago")).toBeInTheDocument();
    expect(screen.getByText("1 turn · 1h ago")).toBeInTheDocument();
    expect(screen.getByText("1 turn · 1d ago")).toBeInTheDocument();
  });

  it("select, new chat and delete request work", async () => {
    const onSelect = vi.fn();
    const onNewChat = vi.fn();
    const onDeleteRequest = vi.fn();
    render(
      <SessionSidebar {...props({ onSelect, onNewChat, onDeleteRequest })} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    await userEvent.click(
      screen.getByRole("button", { name: "First session" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onNewChat).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("s-1");
    expect(onDeleteRequest).toHaveBeenCalledWith("s-1");
  });

  it("selects a session when clicking the row metadata or row background", async () => {
    const onSelect = vi.fn();
    const sessions = [
      session(),
      session({ id: "s-2", title: "Second session" }),
    ];
    render(<SessionSidebar {...props({ sessions, onSelect })} />);
    const firstRow = screen.getByText("First session").closest("li")!;
    const meta = within(firstRow).getByText(/1 turn/);
    await userEvent.click(meta);
    expect(onSelect).toHaveBeenLastCalledWith("s-1");
    const secondRow = screen.getByText("Second session").closest("li")!;
    await userEvent.click(secondRow);
    expect(onSelect).toHaveBeenLastCalledWith("s-2");
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it("does not select a row when its Rename or Delete icon is clicked", async () => {
    const onSelect = vi.fn();
    const onDeleteRequest = vi.fn();
    render(<SessionSidebar {...props({ onSelect, onDeleteRequest })} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Session title")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel rename" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onDeleteRequest).toHaveBeenCalledWith("s-1");
  });

  it("negative: in-flight delete disables the row Delete and shows Deleting…", () => {
    render(<SessionSidebar {...props({ deletingId: "s-1" })} />);
    const button = screen.getByRole("button", { name: "Deleting…" });
    expect(button).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Delete" }),
    ).not.toBeInTheDocument();
  });

  it("negative: item-level delete error renders an alert only for the affected id", () => {
    const { rerender } = render(
      <SessionSidebar
        {...props({
          deleteError: { id: "s-1", message: "Could not delete session." },
        })}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not delete session.",
    );
    rerender(
      <SessionSidebar
        {...props({
          deleteError: { id: "other", message: "Not for this row" },
        })}
      />,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("theme toggle invokes onToggleTheme and reflects the current theme", async () => {
    const onToggleTheme = vi.fn();
    const { rerender } = render(
      <SessionSidebar {...props({ theme: "light", onToggleTheme })} />,
    );
    const lightButton = screen.getByRole("button", {
      name: "Switch to dark theme",
    });
    expect(lightButton).toHaveAttribute("aria-pressed", "true");
    const lightIcon = lightButton.querySelector("svg path")?.getAttribute("d");
    await userEvent.click(lightButton);
    expect(onToggleTheme).toHaveBeenCalledTimes(1);
    rerender(<SessionSidebar {...props({ theme: "dark", onToggleTheme })} />);
    const darkButton = screen.getByRole("button", {
      name: "Switch to light theme",
    });
    expect(darkButton).toBeInTheDocument();
    expect(darkButton).toHaveAttribute("aria-pressed", "false");
    expect(darkButton.querySelector("svg path")?.getAttribute("d")).toBe(
      lightIcon,
    );
    expect(
      screen.getByRole("heading", { name: "Guardrails" }),
    ).toBeInTheDocument();
  });

  it("renders an optional footer below the session list", () => {
    render(<SessionSidebar {...props({ footer: <div>panel-footer</div> })} />);
    expect(screen.getByText("panel-footer")).toBeInTheDocument();
  });

  it("negative: offline disables Delete with a visible reason", () => {
    render(<SessionSidebar {...props({ offline: true })} />);
    expect(screen.getByText("Offline — deleting disabled")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  });
});

describe("F-U07 SessionSidebar rename", () => {
  it("opens an inline title editor, trims and saves through onRename", async () => {
    const onRename = vi.fn(async () => null);
    render(<SessionSidebar {...props({ onRename })} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    const input = screen.getByLabelText("Session title");
    expect(input).toHaveValue("First session");
    expect(input).toHaveFocus();
    await userEvent.clear(input);
    await userEvent.type(input, "  Renamed session  ");
    await userEvent.click(screen.getByRole("button", { name: "Save title" }));
    expect(onRename).toHaveBeenCalledWith("s-1", "Renamed session");
    expect(screen.queryByLabelText("Session title")).not.toBeInTheDocument();
  });

  it("submitting the inline form prevents navigation and saves once", () => {
    const onRename = vi.fn(async () => null);
    render(<SessionSidebar {...props({ onRename })} />);
    return userEvent
      .click(screen.getByRole("button", { name: "Rename session" }))
      .then(() => {
        const form = screen.getByLabelText("Session title").closest("form")!;
        expect(fireEvent.submit(form)).toBe(false);
        expect(onRename).toHaveBeenCalledTimes(1);
      });
  });

  it("negative: an empty title shows an alert and never calls onRename", async () => {
    const onRename = vi.fn(async () => null);
    render(<SessionSidebar {...props({ onRename })} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    await userEvent.clear(screen.getByLabelText("Session title"));
    await userEvent.click(screen.getByRole("button", { name: "Save title" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Title cannot be empty.",
    );
    expect(onRename).not.toHaveBeenCalled();
  });

  it("negative: a failed rename keeps the editor open with the alert", async () => {
    const onRename = vi.fn(async () => "Could not rename session.");
    render(<SessionSidebar {...props({ onRename })} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save title" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not rename session.",
    );
    expect(screen.getByLabelText("Session title")).toBeInTheDocument();
  });

  it("Cancel after a failed rename clears the alert when reopening the editor", async () => {
    const onRename = vi.fn(async () => "Could not rename session.");
    render(<SessionSidebar {...props({ onRename })} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save title" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not rename session.",
    );
    expect(screen.getByRole("button", { name: "Save title" })).toBeEnabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel rename" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    expect(screen.getByLabelText("Session title")).toHaveValue("First session");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("starting a rename on another session while one failed shows no stale alert", async () => {
    const sessions = [
      session({ id: "s-1", title: "First session" }),
      session({ id: "s-2", title: "Second session" }),
    ];
    const onRename = vi.fn(async (id: string) =>
      id === "s-1" ? "Could not rename session." : null,
    );
    render(<SessionSidebar {...props({ sessions, onRename })} />);
    const first = screen.getByText("First session").closest("li")!;
    await userEvent.click(
      within(first).getByRole("button", { name: "Rename session" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save title" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not rename session.",
    );
    const second = screen.getByText("Second session").closest("li")!;
    await userEvent.click(
      within(second).getByRole("button", { name: "Rename session" }),
    );
    expect(screen.getByLabelText("Session title")).toHaveValue(
      "Second session",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("saving a corrected title clears the prior alert while the request is pending", async () => {
    let release!: (value: string | null) => void;
    const onRename = vi
      .fn()
      .mockResolvedValueOnce("Could not rename session.")
      .mockImplementationOnce(
        () => new Promise<string | null>((resolve) => (release = resolve)),
      );
    render(<SessionSidebar {...props({ onRename })} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save title" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save title" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    release(null);
    await screen.findByRole("button", { name: "Rename session" });
  });

  it("Escape and Cancel both leave edit mode without calling onRename", async () => {
    const onRename = vi.fn(async () => null);
    render(<SessionSidebar {...props({ onRename })} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    expect(
      fireEvent.keyDown(screen.getByLabelText("Session title"), {
        key: "Escape",
      }),
    ).toBe(false);
    expect(screen.queryByLabelText("Session title")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel rename" }),
    );
    expect(screen.queryByLabelText("Session title")).not.toBeInTheDocument();
    expect(onRename).not.toHaveBeenCalled();
  });

  it("shows saving state and disables the editor while onRename is pending", async () => {
    let release!: (value: string | null) => void;
    const onRename = vi.fn(
      () => new Promise<string | null>((resolve) => (release = resolve)),
    );
    render(<SessionSidebar {...props({ onRename })} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename session" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save title" }));
    expect(screen.getByLabelText("Session title")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save title" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Cancel rename" }),
    ).toBeDisabled();
    release(null);
    expect(
      await screen.findByRole("button", { name: "Rename session" }),
    ).toBeInTheDocument();
  });

  it("negative: Rename is disabled while offline", () => {
    render(<SessionSidebar {...props({ offline: true })} />);
    expect(
      screen.getByRole("button", { name: "Rename session" }),
    ).toBeDisabled();
  });
});
