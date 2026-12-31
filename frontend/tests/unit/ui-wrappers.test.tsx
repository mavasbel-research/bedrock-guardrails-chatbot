import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  AlertDialog,
  Button,
  Collapse,
  IconButton,
  Popover,
  ToastProvider,
  Toggle,
  Tooltip,
  useToast,
} from "../../src/components/ui";

describe("Button", () => {
  it("renders primary by default and fires onClick", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("ghost and danger variants render", () => {
    render(
      <>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "Ghost" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Danger" })).toBeVisible();
  });

  it("loading disables activation and sets aria-busy", () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Send
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Send" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("disabled blocks activation", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Off
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Off" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("small size renders", () => {
    render(<Button size="sm">Small</Button>);
    expect(screen.getByRole("button", { name: "Small" })).toBeVisible();
  });
});

describe("IconButton", () => {
  it("uses label as its accessible name", () => {
    const onClick = vi.fn();
    render(
      <IconButton label="Delete session" icon={<svg />} onClick={onClick} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete session" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("honours disabled and variant", () => {
    render(
      <IconButton label="Remove" icon={<svg />} variant="danger" disabled />,
    );
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
  });
});

describe("Toggle", () => {
  it("reports pressed changes", () => {
    const onPressedChange = vi.fn();
    render(
      <Toggle
        pressed={false}
        onPressedChange={onPressedChange}
        label="Dark theme"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Dark theme" }));
    expect(onPressedChange.mock.calls[0]?.[0]).toBe(true);
  });

  it("reflects the pressed state", () => {
    render(<Toggle pressed onPressedChange={() => {}} label="Dark theme" />);
    expect(screen.getByRole("button", { name: "Dark theme" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("AlertDialog", () => {
  it("renders title, description and both actions when open", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <AlertDialog
        open
        onOpenChange={() => {}}
        title="Delete this session?"
        description="The conversation is removed from SQLite."
        confirmLabel="Confirm"
        cancelLabel="Cancel"
        danger
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText("Delete this session?")).toBeVisible();
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm).toHaveClass("bg-danger-fg", "text-on-danger");
    expect(confirm).not.toHaveClass("bg-surface");
    fireEvent.click(confirm);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("renders nothing while closed", () => {
    render(
      <AlertDialog
        open={false}
        onOpenChange={() => {}}
        title="Hidden"
        description="Hidden"
        confirmLabel="Confirm"
        cancelLabel="Cancel"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(screen.queryByText("Hidden")).toBeNull();
  });

  it("pending blocks confirm and Escape cancels", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <AlertDialog
        open
        pending
        onOpenChange={onOpenChange}
        title="Delete?"
        description="Pending"
        confirmLabel="Confirm"
        cancelLabel="Cancel"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByText("Delete?"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Delete?")).toBeVisible();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("Tooltip", () => {
  it("shows content on hover", async () => {
    render(
      <Tooltip content="Delete this session">
        <button type="button">Delete</button>
      </Tooltip>,
    );
    fireEvent.mouseMove(screen.getByRole("button", { name: "Delete" }));
    fireEvent.focus(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Delete this session")).toBeVisible();
  });
});

describe("Popover", () => {
  it("opens from its trigger", async () => {
    render(
      <Popover trigger="Info" title="Session info">
        Details body
      </Popover>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Info" }));
    expect(await screen.findByText("Session info")).toBeVisible();
    expect(screen.getByText("Details body")).toBeVisible();
  });
});

describe("Collapse", () => {
  it("toggles panel open and closed", async () => {
    render(
      <Collapse trigger="Teardown details">
        <p>Panel body</p>
      </Collapse>,
    );
    const trigger = screen.getByRole("button", { name: "Teardown details" });
    expect(screen.queryByText("Panel body")).toBeNull();
    fireEvent.click(trigger);
    expect(await screen.findByText("Panel body")).toBeVisible();
    fireEvent.click(trigger);
    expect(screen.queryByText("Panel body")).toBeNull();
  });

  it("supports defaultOpen", () => {
    render(
      <Collapse trigger="Open" defaultOpen>
        <p>Shown</p>
      </Collapse>,
    );
    expect(screen.getByText("Shown")).toBeVisible();
  });
});

describe("Toast", () => {
  function Trigger() {
    const toast = useToast();
    return (
      <button
        type="button"
        onClick={() => toast.add({ title: "Saved", timeout: 0 })}
      >
        Add toast
      </button>
    );
  }

  it("shows an added toast in the viewport", async () => {
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add toast" }));
    });
    expect(await screen.findByText("Saved")).toBeVisible();
  });
});
