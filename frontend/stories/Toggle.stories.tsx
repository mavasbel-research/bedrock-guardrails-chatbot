import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Toggle } from "../src/components/ui";

const meta = {
  title: "Library/Toggle",
  component: Toggle,
  args: { label: "Dark theme", onPressedChange: fn() },
} satisfies Meta<typeof Toggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = {
  args: { pressed: false },
  play: async ({ canvasElement, args }) => {
    const toggle = within(canvasElement).getByRole("button", {
      name: "Dark theme",
    });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(toggle);
    await expect(args.onPressedChange).toHaveBeenCalledTimes(1);
  },
};

export const On: Story = {
  args: { pressed: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("button", { name: "Dark theme" }),
    ).toHaveAttribute("aria-pressed", "true");
  },
};
