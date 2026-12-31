import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { TeardownProvePanel } from "../src/components/TeardownProvePanel";

const meta = {
  title: "Screen/TeardownProvePanel",
  component: TeardownProvePanel,
  args: {
    phase: "idle",
    result: null,
    confirmText: "",
    errorText: "",
    onConfirmText: fn(),
    onCheck: fn(),
    onProve: fn(),
    onRequest: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof TeardownProvePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: /Check resources/ }),
    );
    await expect(args.onCheck).toHaveBeenCalledTimes(1);
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Delete" }),
    );
    await expect(args.onRequest).toHaveBeenCalledTimes(1);
  },
};

export const Confirming: Story = {
  args: { phase: "confirming" },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await expect(args.onCancel).toHaveBeenCalledTimes(1);
  },
};

export const ConfirmingWrongWord: Story = {
  args: {
    phase: "confirming",
    confirmText: "teardown",
    errorText: "Type TEARDOWN exactly.",
  },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Confirm teardown" }),
    );
    await expect(args.onProve).toHaveBeenCalledTimes(1);
  },
};

export const Proving: Story = {
  args: { phase: "proving", confirmText: "TEARDOWN" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", { name: "Confirm teardown" }),
    ).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Cancel" })).toBeDisabled();
  },
};

export const Proved: Story = {
  args: {
    phase: "proved",
    confirmText: "TEARDOWN",
    result: {
      taggedGuardrails: [{ id: "nf90md47aash" }],
      deleted: true,
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("1 tagged")).toBeVisible();
    await expect(canvas.getByText("true")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /copy/i })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onProve).toHaveBeenCalledTimes(1);
  },
};

export const ProvedNone: Story = {
  args: { phase: "proved", result: { taggedGuardrails: [], deleted: false } },
};

export const Failed: Story = {
  args: { phase: "failed", errorText: "Teardown failed." },
};
