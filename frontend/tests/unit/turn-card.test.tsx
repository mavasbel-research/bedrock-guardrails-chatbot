import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TurnCard } from "../../src/components/TurnCard";

describe("F-U05 TurnCard", () => {
  it("safe shows the success label, detail, body and YOU prompt", () => {
    render(
      <TurnCard
        turnNo={1}
        variant="safe"
        prompt="hello"
        body="hello back"
        reason="end_turn"
      />,
    );
    expect(screen.getByText("Safe")).toBeInTheDocument();
    expect(
      screen.getByText("· Guardrail passed · stopReason end_turn"),
    ).toBeInTheDocument();
    expect(screen.getByText("YOU")).toBeInTheDocument();
    expect(screen.getByText("hello back")).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: "Turn 1: safe" }),
    ).toBeInTheDocument();
  });

  it("masked wraps EMAIL and PHONE placeholders in chips", () => {
    render(
      <TurnCard
        turnNo={2}
        variant="masked"
        prompt="contact me"
        body="mail {EMAIL} or call {PHONE} now"
      />,
    );
    expect(screen.getByText("Masked")).toBeInTheDocument();
    expect(
      screen.getByText("· Email anonymized before display"),
    ).toBeInTheDocument();
    expect(screen.getByText("{EMAIL}").tagName).toBe("CODE");
    expect(screen.getByText("{PHONE}").tagName).toBe("CODE");
    expect(screen.getByText("mail")).toBeInTheDocument();
    expect(screen.getByText("or call")).toBeInTheDocument();
    expect(screen.getByText("now")).toBeInTheDocument();
  });

  it("negative: blocked variant ignores any body prop and renders reason only", () => {
    render(
      <TurnCard
        turnNo={3}
        variant="blocked"
        prompt="do a bad thing"
        body="RAW_SECRET_REPLY_SHOULD_NOT_RENDER"
        reason="Blocked by policy."
      />,
    );
    expect(screen.getByText("Blocked")).toBeInTheDocument();
    expect(screen.getByText("· Denied topic stop")).toBeInTheDocument();
    expect(
      screen.getByText(
        "The guardrail blocked this prompt. Rephrase and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Blocked by policy.")).toBeInTheDocument();
    expect(
      screen.queryByText("RAW_SECRET_REPLY_SHOULD_NOT_RENDER"),
    ).not.toBeInTheDocument();
  });

  it("pending shows the waiting state and progress bar", () => {
    const { container } = render(
      <TurnCard turnNo={4} variant="pending" prompt="waiting" />,
    );
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText("· Converse is in flight.")).toBeInTheDocument();
    expect(
      screen.getByText("Waiting for the guardrail verdict…"),
    ).toBeInTheDocument();
    expect(container.querySelector(".pulse")).not.toBeNull();
  });

  it("error shows message and calls Retry", async () => {
    const onRetry = vi.fn();
    render(
      <TurnCard
        turnNo={5}
        variant="error"
        prompt="failed"
        reason="Server failed"
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText("Error")).toBeInTheDocument();
    expect(
      screen.getByText("· The request did not complete."),
    ).toBeInTheDocument();
    expect(screen.getByText("Server failed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry turn 5" }));
    expect(screen.getByText("Retry")).toBeInTheDocument();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("uses defaults for omitted bodies and reasons", () => {
    const { rerender } = render(
      <TurnCard turnNo={1} variant="safe" prompt="p" />,
    );
    expect(screen.queryByText("stop: end_turn")).toBeNull();
    rerender(<TurnCard turnNo={1} variant="masked" prompt="p" />);
    expect(screen.getByText("Masked")).toBeInTheDocument();
    rerender(<TurnCard turnNo={1} variant="blocked" prompt="p" />);
    expect(
      screen.getByText(
        "Denied topic: guardrail policy · stopReason: guardrail_intervened",
      ),
    ).toBeInTheDocument();
    rerender(<TurnCard turnNo={1} variant="error" prompt="p" />);
    expect(screen.getByText("Request failed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry turn 1" })).toBeNull();
  });

  it("negative: unknown variant falls back to error without crashing", () => {
    render(
      <TurnCard turnNo={6} variant={"bogus" as never} prompt="bad variant" />,
    );
    expect(screen.getByText("Error")).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: "Turn 6: error" }),
    ).toBeInTheDocument();
  });

  it("renders an empty masked body when the body prop is absent", () => {
    render(<TurnCard turnNo={1} variant="masked" prompt="p" />);
    expect(
      screen.getByRole("article", { name: "Turn 1: masked" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Stryker/)).toBeNull();
  });
});
