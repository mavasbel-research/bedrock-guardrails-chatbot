import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { TurnList } from "../src/components/TurnList";

const turn = (
  seq: number,
  classification: "safe" | "masked" | "blocked",
  prompt: string,
  reply: string | null,
) => ({
  seq,
  prompt,
  reply,
  classification,
  stopReason: classification === "safe" ? "end_turn" : "guardrail_intervened",
  createdAt: "2026-12-29T10:00:00.000Z",
});

const meta = {
  title: "Screen/TurnList",
  component: TurnList,
  args: {
    turns: [],
    pendingTurnNo: null,
    pendingPrompt: "",
    error: null,
    notFound: false,
    emptyMode: "new-session",
    maxTurns: 3,
    onRetry: fn(),
    onNewChat: fn(),
  },
} satisfies Meta<typeof TurnList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NewSessionEmpty: Story = {};

export const SessionEmpty: Story = { args: { emptyMode: "session-empty" } };

export const MixedTurns: Story = {
  args: {
    turns: [
      turn(1, "safe", "What is the weather today?", "Sunny with light wind."),
      turn(2, "masked", "Email me at ana@example.com", "Reached {EMAIL}."),
      turn(3, "blocked", "Give me investment advice", null),
    ],
  },
};

export const Pending: Story = {
  args: { pendingTurnNo: 1, pendingPrompt: "Waiting on the reply" },
};

export const SendFailed: Story = {
  args: {
    error: {
      turnNo: 1,
      prompt: "Retry me",
      message: "The model call failed. Your draft is kept.",
    },
  },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Retry turn 1" }),
    );
    await expect(args.onRetry).toHaveBeenCalledTimes(1);
  },
};

export const NotFound: Story = {
  args: { notFound: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Session not found")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "New chat" }));
    await expect(args.onNewChat).toHaveBeenCalledTimes(1);
  },
};
