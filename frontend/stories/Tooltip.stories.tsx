import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Tooltip } from "../src/components/ui";

const meta = {
  title: "Library/Tooltip",
  component: Tooltip,
  args: {
    content: "Delete this session",
    children: (
      <button type="button" className="min-h-8">
        Delete
      </button>
    ),
  },
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", {
      name: "Delete",
    });
    await userEvent.tab();
    await expect(trigger).toBeVisible();
  },
};

export const HoverShowsContent: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", {
      name: "Delete",
    });
    await userEvent.hover(trigger);
    const tip = await within(canvasElement.ownerDocument.body).findByText(
      "Delete this session",
    );
    await expect(tip).toBeVisible();
  },
};
