import { ArrowLeft, Gear } from "@phosphor-icons/react";
import { Button } from "./ui";

export type TeardownPhase =
  "idle" | "checking" | "confirming" | "proving" | "proved" | "failed";

export interface TeardownResult {
  taggedGuardrails: Array<{ id?: string; arn?: string }>;
  deleted: boolean;
  note?: string;
}

export interface TeardownProvePanelProps {
  phase: TeardownPhase;
  result: TeardownResult | null;
  confirmText: string;
  errorText: string;
  checkMode?: boolean;
  onConfirmText: (value: string) => void;
  onCheck: () => void;
  onProve: () => void;
  onRequest: () => void;
  onCancel: () => void;
  guardrailId?: string;
  guardrailVersion?: string | number;
}

const CONFIRM_WORD = "TEARDOWN";
const META = "meta m-0 font-mono text-[10px] leading-3 text-muted-fg";
const DT = "font-mono text-[10px] text-muted-fg";
const DD = "m-0 break-words font-mono text-[11px] text-fg";

export function TeardownProvePanel(props: TeardownProvePanelProps) {
  const expanded = props.phase !== "idle";
  const localHost = window.location.host;
  return (
    <aside
      className="panel flex shrink-0 flex-col gap-2 rounded-[14px] bg-surface-2 p-3 text-on-surface"
      aria-label="Teardown and proof"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex h-6 items-center gap-[6px]">
          <Gear size={13} aria-hidden="true" />
          <h2 id="teardown-heading" className="m-0 text-xs font-normal text-fg">
            Teardown &amp; prove
          </h2>
        </div>
        {props.phase === "proved" || props.phase === "failed" ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close"
            title="Back"
            className="rounded-full border-transparent bg-transparent p-0 text-fg hover:bg-surface"
            style={{ width: 24, height: 24, padding: 0 }}
            onClick={props.onCancel}
          >
            <ArrowLeft size={14} className="shrink-0" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div className="flex items-center gap-[6px]">
        <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-accent-fill" />
        <span className="truncate font-mono text-[9.5px] leading-3 text-fg">
          Guardrail · {props.guardrailId ?? "—"}
          {props.guardrailVersion !== undefined
            ? ` · v${props.guardrailVersion}`
            : ""}
        </span>
      </div>
      <div className="flex items-center gap-[6px]">
        <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-accent-fill" />
        <span className="font-mono text-[9.5px] leading-3 text-fg">
          Budget · USD 10 · monthly
        </span>
      </div>
      {!expanded ? (
        <div className="flex items-center gap-2 pt-1">
          <Button
            id="teardown-button"
            variant="ghost"
            size="sm"
            className="h-[30px] rounded-[15px] border-border bg-surface px-3 text-[11px]"
            aria-expanded={false}
            onClick={props.onCheck}
          >
            Check resources
          </Button>
          <Button
            id="teardown-delete-button"
            variant="danger"
            size="sm"
            className="h-[30px] rounded-[15px] px-[14px] text-[11px]"
            aria-expanded={false}
            onClick={props.onRequest}
          >
            Delete
          </Button>
        </div>
      ) : null}
      {expanded ? (
        <>
          <p className={META}>
            {props.phase === "checking"
              ? "Inspecting tagged experiment resources without deleting anything."
              : "Deletes tagged experiment resources and the monthly budget after confirmation."}
          </p>
          {props.phase === "checking" ? (
            <p id="teardown-checking" className={META} aria-busy="true">
              Checking resources…
            </p>
          ) : null}
          {props.phase === "confirming" || props.phase === "proving" ? (
            <div id="teardown-confirm" className="grid gap-2">
              <label
                htmlFor="teardown-confirm-input"
                className="text-[11px] text-fg"
              >
                Type TEARDOWN to confirm
              </label>
              <input
                id="teardown-confirm-input"
                type="text"
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-control border border-border bg-surface p-2 font-mono text-[11px] text-fg"
                value={props.confirmText}
                disabled={props.phase === "proving"}
                onChange={(event) => props.onConfirmText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    props.onCancel();
                  }
                }}
              />
              {props.errorText ? (
                <p
                  id="teardown-confirm-error"
                  className="field-error m-0 text-[10px] font-medium text-danger-fg"
                >
                  {props.errorText}
                </p>
              ) : null}
              <div className="panel-actions flex flex-wrap gap-2">
                <Button
                  id="teardown-confirm-button"
                  variant="danger"
                  size="sm"
                  className="h-[30px] rounded-[15px] px-3 text-[11px]"
                  disabled={props.phase === "proving"}
                  onClick={() => {
                    if (props.confirmText.trim() !== CONFIRM_WORD) {
                      props.onConfirmText(props.confirmText);
                      props.onProve();
                      return;
                    }
                    props.onProve();
                  }}
                >
                  Confirm teardown
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-[30px] rounded-[15px] px-3 text-[11px]"
                  disabled={props.phase === "proving"}
                  onClick={props.onCancel}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}
          {props.phase === "proved" || props.phase === "failed" ? (
            <div id="teardown-result" className="grid gap-2">
              <h3
                id="teardown-result-heading"
                tabIndex={-1}
                className="m-0 text-xs font-medium text-fg"
              >
                Proof result
              </h3>
              {props.result ? (
                <dl className="result-values m-0 grid gap-2">
                  <div>
                    <dt className={DT}>Tagged guardrails</dt>
                    <dd id="teardown-count" className={DD}>
                      {props.result.taggedGuardrails.length} tagged
                    </dd>
                  </div>
                  <div>
                    <dt className={DT}>Guardrail ids</dt>
                    <dd id="teardown-ids" className={DD}>
                      {props.result.taggedGuardrails.length === 0
                        ? "(none)"
                        : props.result.taggedGuardrails
                            .map((item) => item.id ?? item.arn ?? "?")
                            .join(", ")}
                    </dd>
                  </div>
                  <div>
                    <dt className={DT}>Deleted</dt>
                    <dd id="teardown-deleted" className={DD}>
                      {props.result.deleted ? "true" : "false (check mode)"}
                    </dd>
                  </div>
                </dl>
              ) : null}
              {props.phase === "failed" ? (
                <p
                  id="teardown-error"
                  className="field-error m-0 text-[10px] font-medium text-danger-fg"
                >
                  {props.errorText} Prior proof (if any) is kept.
                </p>
              ) : null}
              <div className="panel-actions flex flex-wrap gap-2">
                <Button
                  id="teardown-retry-button"
                  variant="ghost"
                  size="sm"
                  className="h-[30px] rounded-[15px] px-3 text-[11px]"
                  onClick={
                    props.checkMode === true || props.result?.deleted === false
                      ? props.onCheck
                      : props.onProve
                  }
                >
                  {props.checkMode === true || props.result?.deleted === false
                    ? "Check again"
                    : "Retry"}
                </Button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      <span className="font-mono text-[9px] leading-3 text-muted-fg">
        Local only · {localHost}
      </span>
    </aside>
  );
}
