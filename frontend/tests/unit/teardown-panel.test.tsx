import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  TeardownProvePanel,
  type TeardownProvePanelProps,
} from "../../src/components/TeardownProvePanel";

function props(
  overrides: Partial<TeardownProvePanelProps> = {},
): TeardownProvePanelProps {
  return {
    phase: "idle",
    result: null,
    confirmText: "",
    errorText: "",
    onConfirmText: vi.fn(),
    onProve: vi.fn(),
    onRequest: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
}

describe("F-U08 TeardownProvePanel", () => {
  it("idle panel never calls onProve; Check resources checks and Delete requests teardown", async () => {
    const onCheck = vi.fn();
    const onProve = vi.fn();
    const onRequest = vi.fn();
    render(<TeardownProvePanel {...props({ onCheck, onProve, onRequest })} />);
    expect(
      screen.queryByText("Type TEARDOWN to confirm"),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Check\s+resources/i }),
    );
    expect(onCheck).toHaveBeenCalledTimes(1);
    expect(onRequest).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onRequest).toHaveBeenCalledTimes(1);
    expect(onProve).not.toHaveBeenCalled();
  });

  it("checking state shows progress without the destructive confirm form", () => {
    render(<TeardownProvePanel {...props({ phase: "checking" })} />);
    expect(screen.getByText("Checking resources…")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(
      screen.queryByText("Type TEARDOWN to confirm"),
    ).not.toBeInTheDocument();
  });

  it("check-mode result offers Check again and calls onCheck, while a teardown result calls onProve", async () => {
    const onCheck = vi.fn();
    const onProve = vi.fn();
    const { rerender } = render(
      <TeardownProvePanel
        {...props({
          phase: "proved",
          result: { taggedGuardrails: [{ id: "g-1" }], deleted: false },
          onCheck,
          onProve,
        })}
      />,
    );
    expect(screen.getByText("false (check mode)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(onCheck).toHaveBeenCalledTimes(1);
    expect(onProve).not.toHaveBeenCalled();
    rerender(
      <TeardownProvePanel
        {...props({
          phase: "proved",
          result: { taggedGuardrails: [], deleted: true },
          onCheck,
          onProve,
        })}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onProve).toHaveBeenCalledTimes(1);
  });

  it("confirming state calls onProve with any text and forwards input changes", async () => {
    const onProve = vi.fn();
    const onConfirmText = vi.fn();
    render(
      <TeardownProvePanel
        {...props({
          phase: "confirming",
          confirmText: "wrong",
          onProve,
          onConfirmText,
        })}
      />,
    );
    const input = screen.getByLabelText("Type TEARDOWN to confirm");
    await userEvent.type(input, "X");
    expect(onConfirmText).toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(onProve).toHaveBeenCalledTimes(1);
    expect(onConfirmText).toHaveBeenLastCalledWith("wrong");
  });

  it("negative: wrong, empty and whitespace confirm text is forwarded before onProve; exact text is not", async () => {
    const onProve = vi.fn();
    const onConfirmText = vi.fn();
    const { rerender } = render(
      <TeardownProvePanel
        {...props({
          phase: "confirming",
          confirmText: "",
          onProve,
          onConfirmText,
        })}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(onConfirmText).toHaveBeenLastCalledWith("");
    expect(onProve).toHaveBeenCalledTimes(1);
    rerender(
      <TeardownProvePanel
        {...props({
          phase: "confirming",
          confirmText: "   ",
          onProve,
          onConfirmText,
        })}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(onConfirmText).toHaveBeenLastCalledWith("   ");
    expect(onProve).toHaveBeenCalledTimes(2);
    rerender(
      <TeardownProvePanel
        {...props({
          phase: "confirming",
          confirmText: " TEARDOWN ",
          onProve,
          onConfirmText,
        })}
      />,
    );
    const before = onConfirmText.mock.calls.length;
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(onConfirmText.mock.calls.length).toBe(before);
    expect(onProve).toHaveBeenCalledTimes(3);
  });

  it("negative: proved phase hides Check resources and Escape prevents default", async () => {
    const onRequest = vi.fn();
    const onCancel = vi.fn();
    const onProve = vi.fn();
    const { rerender } = render(
      <TeardownProvePanel
        {...props({
          phase: "proved",
          result: { taggedGuardrails: [], deleted: true },
          onRequest,
          onCancel,
          onProve,
        })}
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Check\s+resources/i }),
    ).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRequest).not.toHaveBeenCalled();
    expect(onProve).toHaveBeenCalledTimes(1);
    rerender(
      <TeardownProvePanel {...props({ phase: "confirming", onCancel })} />,
    );
    const input = screen.getByLabelText("Type TEARDOWN to confirm");
    input.focus();
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("confirming state with exact TEARDOWN calls onProve and Escape calls onCancel", async () => {
    const onProve = vi.fn();
    const onCancel = vi.fn();
    render(
      <TeardownProvePanel
        {...props({
          phase: "confirming",
          confirmText: "TEARDOWN",
          onProve,
          onCancel,
        })}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm teardown" }),
    );
    expect(onProve).toHaveBeenCalledTimes(1);
    const input = screen.getByLabelText("Type TEARDOWN to confirm");
    input.focus();
    await userEvent.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("negative: proving disables input, Confirm and Cancel while showing error text", () => {
    render(
      <TeardownProvePanel
        {...props({
          phase: "proving",
          confirmText: "TEARDOWN",
          errorText: "Waiting",
        })}
      />,
    );
    expect(screen.getByLabelText("Type TEARDOWN to confirm")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Confirm teardown" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByText("Waiting")).toBeInTheDocument();
  });

  it("proved result shows count, ids and deleted true; only the retry action is offered", async () => {
    const onProve = vi.fn();
    render(
      <TeardownProvePanel
        {...props({
          phase: "proved",
          result: {
            taggedGuardrails: [
              { id: "g-1" },
              { arn: "arn:aws:bedrock:us-east-1:1:guardrail/g-2" },
            ],
            deleted: true,
            note: "done",
          },
          onProve,
        })}
      />,
    );
    expect(screen.getByText("2 tagged")).toBeInTheDocument();
    expect(
      screen.getByText("g-1, arn:aws:bedrock:us-east-1:1:guardrail/g-2"),
    ).toBeInTheDocument();
    expect(screen.getByText("true")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copy/i })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onProve).toHaveBeenCalledTimes(1);
  });

  it("result header back arrow calls onCancel", async () => {
    const onCancel = vi.fn();
    render(
      <TeardownProvePanel
        {...props({
          phase: "proved",
          result: { taggedGuardrails: [], deleted: false },
          checkMode: true,
          onCancel,
        })}
      />,
    );
    const close = screen.getByRole("button", { name: "Close" });
    expect(screen.queryByText("Close")).not.toBeInTheDocument();
    await userEvent.click(close);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("check-mode result shows false (check mode), empty ids as (none), and item fallbacks", () => {
    const { rerender } = render(
      <TeardownProvePanel
        {...props({
          phase: "proved",
          result: { taggedGuardrails: [], deleted: false },
        })}
      />,
    );
    expect(screen.getByText("(none)")).toBeInTheDocument();
    expect(screen.getByText("false (check mode)")).toBeInTheDocument();
    rerender(
      <TeardownProvePanel
        {...props({
          phase: "proved",
          result: { taggedGuardrails: [{}], deleted: false },
        })}
      />,
    );
    expect(screen.getByText("?")).toBeInTheDocument();
  });

  it("failed phase shows error and prior proof when present", () => {
    render(
      <TeardownProvePanel
        {...props({
          phase: "failed",
          result: null,
          errorText: "Teardown failed",
        })}
      />,
    );
    expect(screen.getByText(/Teardown failed/)).toBeInTheDocument();
    expect(screen.queryByText("Tagged guardrails")).not.toBeInTheDocument();
  });

  it("shows the guardrail id and optional version suffix", () => {
    const { rerender } = render(
      <TeardownProvePanel
        {...props({
          guardrailId: "g-1",
          guardrailVersion: 2,
          phase: "proved",
          result: null,
        })}
      />,
    );
    expect(screen.getByText(/Guardrail · g-1/)).toHaveTextContent(
      "Guardrail · g-1 · v2",
    );
    rerender(
      <TeardownProvePanel
        {...props({
          guardrailId: "g-1",
          phase: "idle",
          result: { taggedGuardrails: [], deleted: true },
        })}
      />,
    );
    expect(screen.getByText(/Guardrail · g-1/)).toHaveTextContent(
      "Guardrail · g-1",
    );
    expect(screen.queryByText(/Stryker/)).toBeNull();
  });
});

describe("F-U08 TeardownProvePanel resource check", () => {
  it("failed result with a check-mode result offers Check again", async () => {
    const onCheck = vi.fn();
    render(
      <TeardownProvePanel
        {...props({
          phase: "failed",
          result: {
            taggedGuardrails: [{ id: "g-1" }],
            deleted: false,
          },
          errorText: "boom",
          onCheck,
        })}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(onCheck).toHaveBeenCalledTimes(1);
  });

  it("renders an ARN when a tagged guardrail has no id and omits the check-mode suffix for deleted results", () => {
    render(
      <TeardownProvePanel
        {...props({
          phase: "proved",
          result: {
            taggedGuardrails: [{ arn: "arn:aws:bedrock:::guardrail/g-2" }],
            deleted: true,
          },
        })}
      />,
    );
    expect(
      screen.getByText("arn:aws:bedrock:::guardrail/g-2"),
    ).toBeInTheDocument();
    expect(screen.getByText("true")).toBeInTheDocument();
    expect(screen.queryByText("false (check mode)")).not.toBeInTheDocument();
  });
});
