import { ChatCircleDots } from "@phosphor-icons/react";
import type { SessionTurn } from "../api";
import { TurnCard } from "./TurnCard";
import { Button } from "./ui";

export interface TurnListProps {
  turns: SessionTurn[];
  pendingTurnNo: number | null;
  pendingPrompt: string;
  error: { turnNo: number; prompt: string; message: string } | null;
  notFound: boolean;
  emptyMode: "new-session" | "session-empty";
  maxTurns: number;
  onRetry: () => void;
  onNewChat: () => void;
}

export function TurnList(props: TurnListProps) {
  if (props.notFound) {
    return (
      <main
        className="turn-list flex min-h-0 flex-1 flex-col"
        aria-label="Turns"
      >
        <section
          className="not-found my-auto flex flex-col items-start gap-3"
          role="alert"
        >
          <span className="font-mono text-[9px] tracking-wide text-muted-fg">
            SESSION NOT FOUND
          </span>
          <h2 className="m-0 font-display text-[36px] font-medium leading-[40px] text-fg">
            Session not found
          </h2>
          <p className="m-0 text-[13px] leading-5 text-muted-fg">
            The session id is unknown or was deleted. Start a new chat.
          </p>
          <Button variant="primary" onClick={props.onNewChat}>
            New chat
          </Button>
        </section>
      </main>
    );
  }
  return (
    <main
      className="turn-list flex min-h-0 flex-1 flex-col overflow-y-auto"
      aria-label="Turns"
    >
      <section
        role="log"
        aria-label="Conversation"
        aria-live="polite"
        aria-relevant="additions"
        className="turn-list mx-auto flex w-full max-w-[660px] flex-col gap-[18px] pb-[18px] pt-[18px]"
      >
        {props.turns.length === 0 &&
        props.pendingTurnNo === null &&
        props.error === null ? (
          <div className="flex flex-col items-center justify-center gap-[6px] rounded-[14px] bg-surface-2 p-[26px] text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface text-muted-fg">
              <ChatCircleDots size={19} aria-hidden="true" />
            </div>
            <p className="m-0 font-display text-[22px] font-medium leading-[28px] text-fg">
              No turns yet
            </p>
            <p className="m-0 text-[11.5px] leading-4 text-muted-fg">
              Ask the first question to see a verdict.
            </p>
          </div>
        ) : null}
        {props.turns.map((turn) => (
          <TurnCard
            key={turn.seq}
            turnNo={turn.seq}
            variant={turn.classification}
            prompt={turn.prompt}
            body={turn.reply}
            reason="Denied topic: guardrail policy · stopReason: guardrail_intervened"
          />
        ))}
        {props.pendingTurnNo !== null ? (
          <TurnCard
            turnNo={props.pendingTurnNo}
            variant="pending"
            prompt={props.pendingPrompt}
          />
        ) : null}
        {props.error !== null ? (
          <TurnCard
            turnNo={props.error.turnNo}
            variant="error"
            prompt={props.error.prompt}
            reason={props.error.message}
            onRetry={props.onRetry}
          />
        ) : null}
      </section>
    </main>
  );
}
