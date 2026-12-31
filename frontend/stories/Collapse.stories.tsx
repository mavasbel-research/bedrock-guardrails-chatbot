import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Collapse } from "../src/components/ui";

const meta = {
  title: "Library/Collapse",
  component: Collapse,
  args: {
    trigger: "Teardown details",
    children: <p>Deletes tagged experiment resources.</p>,
  },
} satisfies Meta<typeof Collapse>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ClosedByDefault: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByText("Deletes tagged experiment resources."),
    ).toBeNull();
    await userEvent.click(
      canvas.getByRole("button", { name: "Teardown details" }),
    );
    await expect(
      await canvas.findByText("Deletes tagged experiment resources."),
    ).toBeVisible();
  },
};

export const OpenByDefault: Story = {
  args: { defaultOpen: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText("Deletes tagged experiment resources."),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: "Teardown details" }),
    );
    await expect(
      canvas.queryByText("Deletes tagged experiment resources."),
    ).toBeNull();
  },
};
