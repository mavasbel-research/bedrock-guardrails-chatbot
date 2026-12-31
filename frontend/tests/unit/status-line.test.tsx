import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  StatusLine,
  type StatusLineProps,
} from "../../src/components/StatusLine";

function props(overrides: Partial<StatusLineProps> = {}): StatusLineProps {
  return {
    region: "us-east-1",
    model: "amazon.nova-micro-v1:0",
    guardrailId: "95xday5c95ho",
    guardrailVersion: "1",
    turnsUsed: 1,
    turnsMax: 3,
    maxTokens: 512,
    tokenEstimate: 0,
    connectivity: "online",
    ...overrides,
  };
}

describe("F-U04 StatusLine", () => {
  it("renders the six status values and the live label", () => {
    render(<StatusLine {...props()} />);
    expect(screen.getByText("Guardrail live")).toBeInTheDocument();
    expect(screen.getByText("us-east-1")).toBeInTheDocument();
    expect(screen.getByText("amazon.nova-micro-v1:0")).toBeInTheDocument();
    expect(screen.getByText("95xday5c95ho · v1")).toBeInTheDocument();
    expect(screen.getByText("1 / 3 turns")).toBeInTheDocument();
    expect(screen.getByText("0 / 512 tokens")).toBeInTheDocument();
  });

  it("negative: degraded guardrail renders Guardrail not live, not Guardrail live", () => {
    render(<StatusLine {...props({ connectivity: "degraded" })} />);
    expect(screen.getByText("Guardrail not live")).toBeInTheDocument();
    expect(screen.queryByText("Guardrail live")).not.toBeInTheDocument();
  });

  it("renders the offline label and the current token estimate", () => {
    render(
      <StatusLine {...props({ connectivity: "offline", tokenEstimate: 42 })} />,
    );
    expect(screen.getByText("Guardrail offline")).toBeInTheDocument();
    expect(screen.getByText("42 / 512 tokens")).toBeInTheDocument();
  });
});
