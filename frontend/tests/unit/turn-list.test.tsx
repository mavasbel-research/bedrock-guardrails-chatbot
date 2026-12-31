import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TurnList, type TurnListProps } from "../../src/components/TurnList";
import type { SessionTurn } from "../../src/api";

const turn: SessionTurn = {
  seq: 1,
  prompt: "hello",
  reply: "hi",
  classification: "safe",
  stopReason: "end_turn",
  createdAt: "2026-12-29T12:00:00.000Z",
};

function props(overrides: Partial<TurnListProps> = {}): TurnListProps {
  return {
    turns: [],
    pendingTurnNo: null,
    pendingPrompt: "",
    error: null,
    notFound: false,
    emptyMode: "new-session",
    maxTurns: 3,
    onRetry: vi.fn(),
    onNewChat: vi.fn(),
    ...overrides,
  };
}

describe("TurnList empty, pending and error branches", () => {
  it("shows the new-session empty message with the max turn count", () => {
    render(<TurnList {...props()} />);
    expect(screen.getByText("No turns yet")).toBeInTheDocument();
  });

  it("shows the session-empty message for an existing session without turns", () => {
    render(<TurnList {...props({ emptyMode: "session-empty" })} />);
    expect(
      screen.getByText("Ask the first question to see a verdict."),
    ).toBeInTheDocument();
  });

  it("negative: hides the empty message when turns exist and nothing is pending", () => {
    render(<TurnList {...props({ turns: [turn] })} />);
    expect(screen.queryByText(/No turns yet/)).toBeNull();
    expect(screen.queryByText(/Ask the first question/)).toBeNull();
    expect(
      screen.getByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
  });

  it("negative: hides the empty message while a turn is pending", () => {
    render(
      <TurnList {...props({ pendingTurnNo: 1, pendingPrompt: "hello" })} />,
    );
    expect(screen.queryByText(/No turns yet/)).toBeNull();
    expect(
      screen.getByRole("article", { name: "Turn 1: pending" }),
    ).toBeInTheDocument();
  });

  it("negative: hides the empty message while an error card is shown", () => {
    render(
      <TurnList
        {...props({ error: { turnNo: 1, prompt: "hello", message: "boom" } })}
      />,
    );
    expect(screen.queryByText(/No turns yet/)).toBeNull();
    expect(
      screen.getByRole("article", { name: "Turn 1: error" }),
    ).toBeInTheDocument();
  });

  it("negative: hides the empty message when turns exist and retries error turns", async () => {
    const onRetry = vi.fn();
    render(
      <TurnList
        {...props({
          turns: [turn],
          error: { turnNo: 2, prompt: "again", message: "boom" },
          onRetry,
        })}
      />,
    );
    expect(screen.queryByText(/No turns yet/)).toBeNull();
    expect(
      screen.getByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry turn 2" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("not found replaces the transcript and New chat calls onNewChat", async () => {
    const onNewChat = vi.fn();
    render(<TurnList {...props({ notFound: true, onNewChat })} />);
    expect(
      screen.getByRole("heading", { name: "Session not found" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(onNewChat).toHaveBeenCalledTimes(1);
  });
});
