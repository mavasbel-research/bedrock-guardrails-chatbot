import {
  Check,
  DotsThree,
  EyeSlash,
  Prohibit,
  ShieldCheck,
  Warning,
} from "@phosphor-icons/react";
import { Button } from "./ui";

export type TurnVariant = "safe" | "masked" | "blocked" | "pending" | "error";

export interface TurnCardProps {
  turnNo: number;
  variant: TurnVariant;
  prompt: string;
  body?: string | null;
  reason?: string;
  onRetry?: () => void;
}

const LABELS: Record<TurnVariant, string> = {
  safe: "Safe",
  masked: "Masked",
  blocked: "Blocked",
  pending: "Pending",
  error: "Error",
};

const DETAIL: Record<TurnVariant, string> = {
  safe: "· Guardrail passed · stopReason end_turn",
  masked: "· Email anonymized before display",
  blocked: "· Denied topic stop",
  pending: "· Converse is in flight.",
  error: "· The request did not complete.",
};

const TONE: Record<TurnVariant, { text: string; border: string }> = {
  safe: { text: "text-accent-soft-fg", border: "" },
  masked: { text: "text-warning-fg", border: "" },
  blocked: {
    text: "text-danger-fg",
    border: "border-[1.5px] border-danger-fg",
  },
  pending: { text: "text-pending-fg", border: "" },
  error: { text: "text-danger-fg", border: "border-danger-border" },
};

function MaskedBody(props: { text: string }) {
  const parts = props.text.split(/(\{EMAIL\}|\{PHONE\})/g);
  return (
    <p className="turn-body m-0 break-words text-[12.5px] leading-[19px] text-fg">
      {parts.map((part, index) =>
        part === "{EMAIL}" || part === "{PHONE}" ? (
          <code
            key={index}
            className="chip rounded bg-surface-2 px-1 font-mono text-[11px] text-fg"
          >
            {part}
          </code>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </p>
  );
}

export function TurnCard(props: TurnCardProps) {
  const known = Object.hasOwn(LABELS, props.variant);
  const variant: TurnVariant = known ? props.variant : "error";
  const label = LABELS[variant];
  const tone = TONE[variant];
  const icon =
    variant === "safe" ? (
      <ShieldCheck className="flex-none" size={13} aria-hidden="true" />
    ) : variant === "masked" ? (
      <EyeSlash className="flex-none" size={13} aria-hidden="true" />
    ) : variant === "blocked" ? (
      <Prohibit className="flex-none" size={13} aria-hidden="true" />
    ) : variant === "pending" ? (
      <DotsThree className="flex-none" size={16} aria-hidden="true" />
    ) : (
      <Warning className="flex-none" size={13} aria-hidden="true" />
    );
  return (
    <article
      className={`turn flex scroll-mb-[200px] flex-col gap-[10px] rounded-[18px] border bg-surface p-[18px] text-on-surface ${tone.border || "border-border"}`}
      aria-label={`Turn ${props.turnNo}: ${label.toLowerCase()}`}
    >
      <div className="turn-prompt flex min-h-10 items-center gap-[10px] rounded-[10px] bg-surface-2 px-3 py-2">
        <span className="shrink-0 font-mono text-[9px] leading-3 tracking-px text-muted-fg">
          YOU
        </span>
        <p className="m-0 break-words text-[12.5px] leading-[19px] text-fg">
          {props.prompt}
        </p>
      </div>
      <div className={`flex flex-wrap items-center gap-[6px] ${tone.text}`}>
        {icon}
        <span className="text-[11px] leading-4">{label}</span>
        <span className="text-[10.5px] leading-4 text-muted-fg">
          {DETAIL[variant]}
        </span>
      </div>
      {variant === "safe" ? (
        <p className="turn-body m-0 break-words text-[12.5px] leading-[19px] text-fg">
          {props.body ?? ""}
        </p>
      ) : null}
      {variant === "masked" ? <MaskedBody text={props.body ?? ""} /> : null}
      {variant === "blocked" ? (
        <>
          <p className="turn-reason m-0 break-words text-[12.5px] leading-[19px] text-fg">
            The guardrail blocked this prompt. Rephrase and try again.
          </p>
          <div className="flex min-h-[30px] items-center rounded-[8px] bg-danger-strip px-[10px] py-1">
            <p className="m-0 break-words font-mono text-[9.5px] leading-4 text-danger-fg">
              {props.reason ??
                "Denied topic: guardrail policy · stopReason: guardrail_intervened"}
            </p>
          </div>
        </>
      ) : null}
      {variant === "pending" ? (
        <>
          <p className="meta m-0 text-[11.5px] leading-4 text-muted-fg">
            Waiting for the guardrail verdict…
          </p>
          <div className="h-1 w-full overflow-hidden rounded bg-pending-soft">
            <div className="pulse h-1 w-1/2 rounded bg-pending-fg" />
          </div>
        </>
      ) : null}
      {variant === "error" ? (
        <>
          <p className="field-error m-0 break-words text-[12.5px] leading-[19px] text-danger-fg">
            {props.reason ?? "Request failed."}
          </p>
          {props.onRetry ? (
            <div>
              <Button
                variant="danger"
                size="sm"
                aria-label={`Retry turn ${props.turnNo}`}
                onClick={props.onRetry}
              >
                Retry
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
    </article>
  );
}
