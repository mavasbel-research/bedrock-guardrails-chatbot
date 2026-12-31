import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { StatusLine } from "../src/components/StatusLine";

const meta = {
  title: "Screen/StatusLine",
  component: StatusLine,
  args: {
    region: "us-east-1",
    model: "amazon.nova-micro-v1:0",
    guardrailId: "nf90md47aash",
    guardrailVersion: 1,
    turnsUsed: 1,
    turnsMax: 3,
    maxTokens: 512,
    tokenEstimate: 0,
    connectivity: "online",
  },
} satisfies Meta<typeof StatusLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OnlineDark: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("amazon.nova-micro-v1:0")).toBeVisible();
    await expect(canvas.getByText("Guardrail live")).toBeVisible();
    await expect(canvas.getByText("nf90md47aash · v1")).toBeVisible();
  },
};

export const OnlineLight: Story = {};
export const Degraded: Story = { args: { connectivity: "degraded" } };
export const Offline: Story = { args: { connectivity: "offline" } };
