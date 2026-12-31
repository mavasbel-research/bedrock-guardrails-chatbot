import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { IconButton } from "../src/components/ui";

const meta = {
  title: "Library/IconButton",
  component: IconButton,
  args: { icon: <span aria-hidden="true">x</span>, onClick: fn() },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { label: "Delete session" },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Delete session" }),
    );
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};

export const Danger: Story = {
  args: { label: "Delete session", variant: "danger" },
};

export const Disabled: Story = {
  args: { label: "Delete session", disabled: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("button", { name: "Delete session" }),
    ).toBeDisabled();
  },
};
