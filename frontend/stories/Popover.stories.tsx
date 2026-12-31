import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Popover } from "../src/components/ui";

const meta = {
  title: "Library/Popover",
  component: Popover,
  args: {
    trigger: "Info",
    title: "Session info",
    children: "Turns are stored in local SQLite.",
  },
} satisfies Meta<typeof Popover>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Info" }),
    );
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText("Session info")).toBeVisible();
    await expect(
      body.getByText("Turns are stored in local SQLite."),
    ).toBeVisible();
  },
};

export const EscapeCloses: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Info" }),
    );
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText("Session info")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByText("Session info")).toBeNull());
  },
};
