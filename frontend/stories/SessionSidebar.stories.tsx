import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { SessionSidebar } from "../src/components/SessionSidebar";

const sessions = [
  {
    id: "s1",
    title: "Safe prompt about weather",
    createdAt: "2026-12-29T10:00:00.000Z",
    updatedAt: "2026-12-29T10:05:00.000Z",
    turnCount: 2,
  },
  {
    id: "s2",
    title:
      "A very long session title that wraps across two lines in the sidebar list",
    createdAt: "2026-12-28T10:00:00.000Z",
    updatedAt: "2026-12-28T10:05:00.000Z",
    turnCount: 1,
  },
];

const meta = {
  title: "Screen/SessionSidebar",
  component: SessionSidebar,
  args: {
    sessions,
    activeId: "s1",
    loading: false,
    offline: false,
    deletingId: null,
    deleteError: null,
    onSelect: fn(),
    onNewChat: fn(),
    onDeleteRequest: fn(),
    onRename: fn(async () => null),
    onToggleTheme: fn(),
  },
} satisfies Meta<typeof SessionSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ListWithActive: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: /Safe prompt about weather/ }),
    );
    await expect(args.onSelect).toHaveBeenCalledWith("s1");
    await userEvent.click(canvas.getByRole("button", { name: "New chat" }));
    await expect(args.onNewChat).toHaveBeenCalledTimes(1);
  },
};

export const Empty: Story = { args: { sessions: [], activeId: null } };
export const Loading: Story = { args: { sessions: [], loading: true } };
export const Offline: Story = { args: { offline: true } };
export const DeletePending: Story = {
  args: { deletingId: "s1" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", { name: "Deleting…" }),
    ).toBeDisabled();
  },
};
export const DeleteFailed: Story = {
  args: { deleteError: { id: "s1", message: "Could not delete the session." } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Could not delete the session.",
    );
  },
};
