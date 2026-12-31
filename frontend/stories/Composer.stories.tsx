import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { Composer, type ComposerProps } from "../src/components/Composer";

function Harness(props: Partial<ComposerProps>) {
  const [value, setValue] = useState(props.value ?? "");
  const ref = useRef<HTMLTextAreaElement | null>(null);
  return (
    <Composer
      value={value}
      onChange={setValue}
      onSend={props.onSend ?? fn()}
      estimate={props.estimate ?? Math.ceil(value.length / 4)}
      maxTokens={props.maxTokens ?? 512}
      turnsUsed={props.turnsUsed ?? 0}
      turnsMax={props.turnsMax ?? 3}
      pending={props.pending ?? false}
      pendingTurnNo={props.pendingTurnNo ?? 1}
      online={props.online ?? true}
      sendError={props.sendError ?? null}
      textareaRef={ref}
    />
  );
}

const meta = {
  title: "Screen/Composer",
  component: Harness,
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {
  args: { value: "What is the weather today?" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Send" }));
  },
};

export const OverMaxTokens: Story = {
  args: { value: "x".repeat(2100) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", { name: "Send disabled" }),
    ).toBeDisabled();
    await expect(canvas.getAllByText(/MAX_TOKENS/)[0]).toBeVisible();
  },
};

export const AtMaxTurns: Story = {
  args: { value: "One more", turnsUsed: 3, turnsMax: 3 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled();
    await expect(canvas.getAllByText(/MAX_TURNS/)[0]).toBeVisible();
  },
};

export const Pending: Story = {
  args: { value: "Sent", pending: true, pendingTurnNo: 2 },
};

export const Offline: Story = { args: { value: "Kept draft", online: false } };

export const SendError: Story = {
  args: {
    value: "Failed draft",
    sendError: { key: "MAX_TOKENS", message: "Input rejected." },
  },
};
