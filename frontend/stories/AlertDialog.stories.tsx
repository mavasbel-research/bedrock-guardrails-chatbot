import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { AlertDialog } from "../src/components/ui";

const meta = {
  title: "Library/AlertDialog",
  component: AlertDialog,
  args: {
    open: true,
    onOpenChange: fn(),
    title: "Delete this session?",
    description: "The conversation and its turns are removed from SQLite.",
    confirmLabel: "Confirm",
    cancelLabel: "Cancel",
    onConfirm: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof AlertDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DangerOpen: Story = {
  args: { danger: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByText("Delete this session?")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Confirm" }));
    await expect(args.onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await expect(args.onCancel).toHaveBeenCalledTimes(1);
  },
};

export const Pending: Story = {
  args: { danger: true, pending: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const confirm = canvas.getByRole("button", { name: "Confirm" });
    await expect(confirm).toBeDisabled();
    await expect(confirm).toHaveAttribute("aria-busy", "true");
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
};

export const EscapeCancels: Story = {
  args: { danger: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.keyboard("{Escape}");
    await expect(args.onCancel).toHaveBeenCalledTimes(1);
  },
};

export const Closed: Story = {
  args: { open: false, danger: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(canvas.queryByText("Delete this session?")).toBeNull();
  },
};
