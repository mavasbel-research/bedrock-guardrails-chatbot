import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ToastProvider, useToast } from "../src/components/ui";

function Trigger() {
  const toast = useToast();
  return (
    <button
      type="button"
      className="min-h-8"
      onClick={() => toast.add({ title: "Session deleted", timeout: 0 })}
    >
      Add toast
    </button>
  );
}

const meta = {
  title: "Library/Toast",
  component: ToastProvider,
  args: { children: <Trigger /> },
} satisfies Meta<typeof ToastProvider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Added: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Add toast" }),
    );
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText("Session deleted")).toBeVisible();
  },
};
