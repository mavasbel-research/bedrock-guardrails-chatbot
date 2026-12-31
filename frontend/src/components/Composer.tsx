import { Warning } from "@phosphor-icons/react";
import { useRef } from "react";
import { Button } from "./ui";

export interface ComposerError {
  key: "MAX_TOKENS" | "MAX_TURNS" | "prompt" | "DEPENDENCY_ERROR";
  message: string;
}

export interface ComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSend: () => void;
  estimate: number;
  maxTokens: number;
  turnsUsed: number;
  turnsMax: number;
  pending: boolean;
  pendingTurnNo: number;
  online: boolean;
  sendError: ComposerError | null;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function Composer(props: ComposerProps) {
  const lastSendRef = useRef(0);
  const overCap = props.estimate > props.maxTokens;
  const capped = props.turnsUsed >= props.turnsMax;
  const blank = props.value.trim().length === 0;
  const canSend =
    !blank && !overCap && !capped && props.online && !props.pending;
  let reason = "";
  if (!props.online) {
    reason = "Offline — sending disabled";
  } else if (props.pending) {
    reason = `Waiting for turn ${props.pendingTurnNo}…`;
  } else if (capped) {
    reason = "This session has reached MAX_TURNS. Start a new chat.";
  } else if (overCap) {
    reason = `Over MAX_TOKENS · ${props.estimate} / ${props.maxTokens}`;
  } else if (props.sendError) {
    reason = `${props.sendError.key}: ${props.sendError.message}`;
  }
  function submit() {
    const now = Date.now();
    if (!canSend || now - lastSendRef.current < 500) {
      return;
    }
    lastSendRef.current = now;
    props.onSend();
  }
  const warning = overCap && !capped && props.online;
  return (
    <section
      className="composer-wrap mx-auto w-full max-w-[660px] shrink-0 pb-[18px]"
      aria-labelledby="composer-heading"
    >
      <h2 id="composer-heading" className="visually-hidden">
        Send experiment prompt
      </h2>
      <form
        id="composer"
        className={`composer flex flex-col gap-1 rounded-[16px] border bg-surface p-[14px] ${overCap ? "border-[1.5px] border-warning-border" : "border-border"}`}
        aria-label="Send experiment prompt"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor="composer-textarea" className="visually-hidden">
          Prompt
        </label>
        <textarea
          ref={props.textareaRef}
          id="composer-textarea"
          name="prompt"
          rows={3}
          placeholder="Ask about the receipt policy..."
          autoComplete="off"
          spellCheck={true}
          aria-describedby="token-estimate composer-error send-disabled-reason"
          className="scroll-mb-[200px] max-h-[132px] min-h-[60px] w-full resize-none overflow-y-auto border-0 bg-transparent p-0 text-[13px] leading-[19px] text-fg outline-none placeholder:text-muted-fg"
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              if (event.nativeEvent.isComposing) return;
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-[5px] font-mono text-[9.5px] text-muted-fg">
            {reason ? (
              <p
                id="composer-error"
                className={`field-error m-0 flex min-w-0 items-center gap-[5px] font-mono text-[9.5px] ${warning ? "font-medium text-warning-fg" : "text-danger-fg"}`}
              >
                {warning ? <Warning size={12} aria-hidden="true" /> : null}
                {reason}
              </p>
            ) : (
              <p id="composer-error" className="field-error m-0" hidden></p>
            )}
            <span
              id="token-estimate"
              className={reason ? "visually-hidden" : ""}
            >
              {props.estimate} / {props.maxTokens} tokens
            </span>
            {!reason ? (
              <span> · Enter to send · Shift+Enter for new line</span>
            ) : null}
          </div>
          <Button
            id="send-button"
            type="submit"
            variant="primary"
            aria-label={overCap ? "Send disabled" : "Send"}
            disabled={!canSend}
            className={`disabled:border-surface-2 disabled:bg-surface-2 disabled:text-muted-fg disabled:opacity-100 ${
              overCap
                ? "h-7 rounded-[14px] px-3 text-[11px]"
                : "h-[30px] rounded-[15px] px-[14px] text-xs"
            }`}
          >
            {overCap ? "Send disabled" : "Send ↑"}
          </Button>
        </div>
        <p id="send-disabled-reason" className="visually-hidden">
          {reason}
        </p>
      </form>
    </section>
  );
}
