import { ShieldCheck, ShieldSlash } from "@phosphor-icons/react";
import { Tooltip } from "./ui";

export interface StatusLineProps {
  region: string;
  model: string;
  guardrailId: string;
  guardrailVersion: string | number;
  turnsUsed: number;
  turnsMax: number;
  maxTokens: number;
  tokenEstimate?: number;
  connectivity: "online" | "offline" | "degraded";
}

const PILL =
  "inline-flex h-6 shrink-0 items-center rounded-[12px] bg-surface-2 px-[10px] font-mono text-[9.5px] text-muted-fg";

export function StatusLine(props: StatusLineProps) {
  const connectivity =
    props.connectivity === "online"
      ? "Guardrail live"
      : props.connectivity === "offline"
        ? "Guardrail offline"
        : "Guardrail not live";
  const live = props.connectivity === "online";
  return (
    <header
      className="statusline sticky top-0 z-10 flex h-[62px] shrink-0 items-center gap-[10px] border border-border bg-surface px-6 dark:bg-panel"
      aria-label="Status"
    >
      <div
        className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full ${live ? "bg-accent-soft text-accent-soft-fg" : "bg-danger-soft text-danger-fg"}`}
      >
        {live ? (
          <ShieldCheck size={14} aria-hidden="true" />
        ) : (
          <ShieldSlash size={14} aria-hidden="true" />
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-px">
        <span
          id="status-connectivity"
          className="text-xs font-normal leading-4 text-fg"
        >
          {connectivity}
        </span>
        <span className="truncate font-mono text-[9px] leading-3 text-muted-fg">
          <span id="status-region">{props.region}</span>
          <span aria-hidden="true"> · </span>
          <span id="status-model">{props.model}</span>
        </span>
      </div>
      <div className="min-w-4 flex-1" />
      <Tooltip
        content={`Guardrail id: ${props.guardrailId} · version ${props.guardrailVersion}`}
      >
        <span className={PILL}>
          <span id="status-guardrail">
            {props.guardrailId} · v{props.guardrailVersion}
          </span>
        </span>
      </Tooltip>
      <span className={PILL}>
        <span id="status-turns">
          {props.turnsUsed} / {props.turnsMax} turns
        </span>
      </span>
      <span className={PILL}>
        <span id="status-tokens">
          {props.tokenEstimate ?? 0} / {props.maxTokens} tokens
        </span>
      </span>
    </header>
  );
}
