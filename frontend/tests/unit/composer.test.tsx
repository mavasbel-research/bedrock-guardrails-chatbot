import { createRef } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Composer, type ComposerProps } from "../../src/components/Composer";

function props(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    value: "hello",
    onChange: vi.fn(),
    onSend: vi.fn(),
    estimate: 2,
    maxTokens: 512,
    turnsUsed: 0,
    turnsMax: 3,
    pending: false,
    pendingTurnNo: 1,
    online: true,
    sendError: null,
    textareaRef: createRef<HTMLTextAreaElement>(),
    ...overrides,
  };
}

describe("F-U06 Composer estimate and caps", () => {
  it("shows 0, 1, 512 and 513 token estimates with exact cap copy", () => {
    const { rerender } = render(<Composer {...props({ estimate: 0 })} />);
    expect(screen.getByText("0 / 512 tokens")).toBeInTheDocument();
    rerender(<Composer {...props({ estimate: 1 })} />);
    expect(screen.getByText("1 / 512 tokens")).toBeInTheDocument();
    rerender(<Composer {...props({ estimate: 512 })} />);
    expect(screen.getByText("512 / 512 tokens")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    rerender(<Composer {...props({ estimate: 513 })} />);
    expect(screen.getByText("513 / 512 tokens")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Send disabled" }),
    ).toBeDisabled();
    expect(
      screen.getAllByText("Over MAX_TOKENS · 513 / 512").length,
    ).toBeGreaterThan(0);
  });

  it("negative: at-limit estimate 512 keeps Send enabled", () => {
    render(<Composer {...props({ estimate: 512 })} />);
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    expect(screen.queryByText(/MAX_TOKENS/)).not.toBeInTheDocument();
  });

  it("disables Send with each reason branch", () => {
    const { rerender } = render(<Composer {...props({ value: "   " })} />);
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    rerender(<Composer {...props({ online: false })} />);
    expect(
      screen.getAllByText("Offline — sending disabled").length,
    ).toBeGreaterThan(0);
    rerender(<Composer {...props({ pending: true, pendingTurnNo: 2 })} />);
    expect(screen.getAllByText("Waiting for turn 2…").length).toBeGreaterThan(
      0,
    );
    rerender(<Composer {...props({ turnsUsed: 3, turnsMax: 3 })} />);
    expect(
      screen.getAllByText(
        "This session has reached MAX_TURNS. Start a new chat.",
      ).length,
    ).toBeGreaterThan(0);
    rerender(
      <Composer
        {...props({
          sendError: { key: "MAX_TOKENS", message: "too long" },
        })}
      />,
    );
    expect(screen.getAllByText("MAX_TOKENS: too long").length).toBeGreaterThan(
      0,
    );
  });

  it("sends on submit and Enter, leaves Shift+Enter for newline, throttled within 500 ms", async () => {
    let now = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const onSend = vi.fn();
    render(<Composer {...props({ onSend })} />);
    const form = document.getElementById("composer") as HTMLFormElement;
    fireEvent.submit(form);
    expect(onSend).toHaveBeenCalledTimes(1);
    now = 1200;
    fireEvent.submit(form);
    expect(onSend).toHaveBeenCalledTimes(1);
    now = 1601;
    fireEvent.submit(form);
    expect(onSend).toHaveBeenCalledTimes(2);
    const textarea = screen.getByLabelText("Prompt");
    expect(fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true })).toBe(
      true,
    );
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(
      fireEvent.keyDown(textarea, { key: "Enter", isComposing: true }),
    ).toBe(true);
    expect(onSend).toHaveBeenCalledTimes(2);
    now = 2200;
    expect(fireEvent.keyDown(textarea, { key: "Enter" })).toBe(false);
    expect(onSend).toHaveBeenCalledTimes(3);
    now = 2300;
    expect(fireEvent.keyDown(textarea, { key: "Enter" })).toBe(false);
    expect(onSend).toHaveBeenCalledTimes(3);
    now = 2700;
    expect(fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true })).toBe(
      false,
    );
    expect(onSend).toHaveBeenCalledTimes(4);
    now = 3300;
    expect(fireEvent.keyDown(textarea, { key: "a", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(textarea, { key: "a", metaKey: true })).toBe(true);
    expect(onSend).toHaveBeenCalledTimes(4);
    now = 4200;
    const formAgain = document.getElementById("composer") as HTMLFormElement;
    expect(fireEvent.submit(formAgain)).toBe(false);
    expect(onSend).toHaveBeenCalledTimes(5);
  });

  it("renders a three-line scrollable prompt textarea", () => {
    render(<Composer {...props()} />);
    const textarea = screen.getByLabelText("Prompt");
    expect(textarea).toHaveAttribute("rows", "3");
    expect(textarea).toHaveClass("overflow-y-auto", "min-h-[60px]");
  });

  it("allows a send at exactly 500 ms after the previous send", () => {
    let now = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const onSend = vi.fn();
    render(<Composer {...props({ onSend })} />);
    const form = document.getElementById("composer") as HTMLFormElement;
    fireEvent.submit(form);
    expect(onSend).toHaveBeenCalledTimes(1);
    now = 1500;
    fireEvent.submit(form);
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it("does not send when disabled by blank, offline, pending, capped or over cap", () => {
    const onSend = vi.fn();
    const { rerender } = render(<Composer {...props({ value: "", onSend })} />);
    fireEvent.submit(document.getElementById("composer") as HTMLFormElement);
    rerender(<Composer {...props({ online: false, onSend })} />);
    fireEvent.submit(document.getElementById("composer") as HTMLFormElement);
    rerender(<Composer {...props({ pending: true, onSend })} />);
    fireEvent.submit(document.getElementById("composer") as HTMLFormElement);
    rerender(<Composer {...props({ estimate: 513, onSend })} />);
    fireEvent.submit(document.getElementById("composer") as HTMLFormElement);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("forwards textarea changes to onChange", async () => {
    const onChange = vi.fn();
    const ref = createRef<HTMLTextAreaElement>();
    render(<Composer {...props({ value: "", onChange, textareaRef: ref })} />);
    expect(ref.current).toBe(screen.getByLabelText("Prompt"));
    await userEvent.type(screen.getByLabelText("Prompt"), "ab");
    expect(onChange).toHaveBeenCalled();
  });
});
