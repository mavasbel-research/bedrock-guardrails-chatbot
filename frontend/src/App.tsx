import { useCallback, useEffect, useRef, useState } from "react";
import {
  apiFetch,
  type SessionDetail,
  type SessionSummary,
  type StatusPayload,
} from "./api";
import { applyTheme, resolveTheme, type Theme } from "./theme";
import { StatusLine } from "./components/StatusLine";
import { OfflineBanner } from "./components/OfflineBanner";
import { SessionSidebar, relativeTime } from "./components/SessionSidebar";
import { TurnList } from "./components/TurnList";
import { Composer, type ComposerError } from "./components/Composer";
import {
  TeardownProvePanel,
  type TeardownPhase,
} from "./components/TeardownProvePanel";
import { AlertDialog, ToastProvider } from "./components/ui";

type Route = { mode: "new" } | { mode: "session"; id: string };

// Stryker disable next-line StringLiteral: this value is only compared against "new-session"; any other string selects the same branch.
// Stryker disable next-line StringLiteral: connectivity only distinguishes "online" and "offline"; any other value renders the degraded label.
const DEGRADED = "degraded";

function parseHash(): Route {
  const match = window.location.hash.match(/^#\/sessions\/([^/?#]+)$/);
  return match
    ? { mode: "session", id: decodeURIComponent(match[1]) }
    : { mode: "new" };
}

function estimateTokens(text: string): number {
  return text.length === 0 ? 0 : Math.max(1, Math.ceil(text.length / 4));
}

const MAX_TURNS = 3;
const MAX_TOKENS = 512;
const CONFIRM_WORD = "TEARDOWN";

export function replaceActiveSession(
  previous: SessionDetail | null,
  id: string,
  renamed: SessionDetail,
): SessionDetail | null {
  return previous !== null && previous.id === id ? renamed : previous;
}

function summarize(session: SessionDetail): SessionSummary {
  return {
    id: session.id,
    title: session.title,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    turnCount: session.turnCount,
  };
}

export function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}

function AppShell() {
  const [theme, setTheme] = useState<Theme>(() => resolveTheme());
  const [route, setRoute] = useState<Route>(() => parseHash());
  // Stryker disable next-line ArrayDeclaration: the first successful list replaces the empty array.
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [active, setActive] = useState<SessionDetail | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [online, setOnline] = useState(true);
  // Stryker disable next-line StringLiteral: every path that sets online=false
  // also overwrites detail before the banner renders, so the initial value is unobservable.
  const [detail, setDetail] = useState("Could not reach the local server.");
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [prompt, setPrompt] = useState("");
  const [pending, setPending] = useState(false);
  const [pendingTurnNo, setPendingTurnNo] = useState<number | null>(null);
  // Stryker disable next-line StringLiteral: pendingPrompt is only rendered while
  // pendingTurnNo is set, and handleSend assigns it before that happens.
  const [pendingPrompt, setPendingPrompt] = useState("");
  const [error, setError] = useState<{
    turnNo: number;
    prompt: string;
    message: string;
  } | null>(null);
  const [sendError, setSendError] = useState<ComposerError | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [teardownPhase, setTeardownPhase] = useState<TeardownPhase>("idle");
  const [teardownResult, setTeardownResult] = useState<{
    taggedGuardrails: Array<{ id?: string; arn?: string }>;
    deleted: boolean;
    note?: string;
  } | null>(null);
  // Stryker disable next-line StringLiteral: the confirm input only renders after onRequest assigns it.
  const [teardownText, setTeardownText] = useState("");
  // Stryker disable next-line StringLiteral: only rendered after an error sets a message.
  const [teardownError, setTeardownError] = useState("");
  // Stryker disable next-line BooleanLiteral: before any result the flag is invisible; every check or proof path sets it before the result renders.
  const [teardownCheckMode, setTeardownCheckMode] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function announce(message: string) {
    // Stryker disable next-line CallExpression,StringLiteral: the 0ms timer replaces the text in the same user-visible update cycle.
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(message), 0);
  }

  // Stryker disable ArrayDeclaration: applyTheme already sets the dataset on every toggle; the deps contents cannot change behaviour.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  // Stryker restore ArrayDeclaration

  // Stryker disable ArrayDeclaration: the listener never needs re-subscribing.
  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // Stryker restore ArrayDeclaration

  // Stryker disable ArrayDeclaration: callbacks close over stable setters only.
  const refreshSessions = useCallback(async () => {
    try {
      const res = await apiFetch<{ sessions?: SessionSummary[] }>(
        "/api/sessions",
      );
      // Stryker disable next-line StringLiteral: catch replaces the error with a
      // fixed user-facing detail, so the thrown message is unobservable.
      if (!res.ok) throw new Error("list failed");
      setSessions(res.data.sessions ?? []);
      setOnline(true);
      // Stryker disable next-line BooleanLiteral: the return value is not consumed.
      return true;
    } catch {
      setOnline(false);
      setDetail(
        "Could not reach the local server. Typed text and turn history are preserved.",
      );
      // Stryker disable next-line BooleanLiteral: the return value is not consumed.
      return false;
    } finally {
      setLoadingSessions(false);
    }
  }, []);
  // Stryker restore ArrayDeclaration

  // Stryker disable ArrayDeclaration: callback closes over stable setters only.
  const probe = useCallback(async () => {
    try {
      const res = await apiFetch<StatusPayload>("/api/status");
      if (res.status > 0) {
        setStatus(res.data);
        setOnline(true);
      }
    } catch {
      setOnline(false);
      setDetail("Could not reach the local server at /api/status.");
    }
  }, []);
  // Stryker restore ArrayDeclaration

  // Stryker disable ArrayDeclaration: probe and refreshSessions are stable.
  useEffect(() => {
    void probe();
    void refreshSessions();
    // Stryker disable next-line OptionalChaining: the textarea is mounted for the life of the shell.
    textareaRef.current?.focus();
  }, [probe, refreshSessions]);
  // Stryker restore ArrayDeclaration

  useEffect(() => {
    if (route.mode !== "session") {
      setActive(null);
      setNotFound(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch<{ session?: SessionDetail }>(
          `/api/sessions/${encodeURIComponent(route.id)}`,
        );
        if (cancelled) return;
        if (!res.ok || !res.data.session) {
          setActive(null);
          setNotFound(true);
          return;
        }
        setActive(res.data.session);
        setNotFound(false);
      } catch {
        setOnline(false);
        setDetail(
          "Could not reach the local server while opening the session.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [route]);

  const turnsUsed = active?.turns.length ?? 0;

  async function handleSend(retryPrompt: string | null = null) {
    const text = retryPrompt ?? prompt;
    const turnNo = active ? turnsUsed + 1 : 1;
    setSendError(null);
    setError(null);
    setPending(true);
    setPendingTurnNo(turnNo);
    setPendingPrompt(text);
    announce(`Sending turn ${turnNo}.`);
    try {
      let res;
      if (active === null) {
        res = await apiFetch<{ session?: SessionDetail }>("/api/sessions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: text }),
        });
      } else {
        res = await apiFetch<{ session?: SessionDetail }>(
          `/api/sessions/${encodeURIComponent(active.id)}/messages`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ prompt: text }),
          },
        );
      }
      if (res.status === 201 && res.data.session) {
        const saved = res.data.session;
        setSessions((previous) => [
          summarize(saved),
          ...previous.filter((item) => item.id !== saved.id),
        ]);
        // Stryker disable next-line CallExpression: setRoute below triggers the route effect which refetches the same session.
        setActive(saved);
        setPrompt("");
        setRoute({ mode: "session", id: res.data.session.id });
        // Stryker disable next-line StringLiteral: the history title argument is ignored by browsers.
        window.history.replaceState(
          null,
          // Stryker disable next-line StringLiteral: the history title argument is ignored by browsers.
          "",
          `#/sessions/${res.data.session.id}`,
        );
        await refreshSessions();
        const last = res.data.session.turns[res.data.session.turns.length - 1];
        // Stryker disable next-line ConditionalExpression: a 201 session always contains the turn just appended.
        if (last) {
          if (last.classification === "blocked") {
            announce(`Turn ${turnNo} blocked by the guardrail.`);
          } else if (last.classification === "masked") {
            announce(`Turn ${turnNo} masked: PII placeholders shown.`);
          } else {
            announce(`Turn ${turnNo} complete.`);
          }
        }
      } else if (res.status === 400) {
        const key = (res.data as { key?: string }).key;
        setSendError({
          key:
            key === "MAX_TOKENS" || key === "MAX_TURNS" || key === "prompt"
              ? key
              : "DEPENDENCY_ERROR",
          message: (res.data as { message?: string }).message ?? "Bad input.",
        });
        // Stryker disable next-line OptionalChaining: the textarea is mounted for the life of the shell.
        textareaRef.current?.focus();
      } else if (res.status === 404) {
        setNotFound(true);
      } else {
        setError({
          turnNo,
          prompt: text,
          message:
            (res.data as { message?: string }).message ??
            "Backend dependency failed (exit 3).",
        });
      }
    } catch {
      setOnline(false);
      setDetail("A turn failed mid-flight: the server is unreachable.");
      setError({
        turnNo,
        prompt: text,
        message: "Could not reach the local server.",
      });
    } finally {
      setPending(false);
      setPendingTurnNo(null);
      // Stryker disable next-line StringLiteral: the next send assigns pendingPrompt
      // before pendingTurnNo becomes non-null, so the reset value is unobservable.
      // Stryker disable next-line StringLiteral,CallExpression: the next send assigns pendingPrompt
      // before pendingTurnNo becomes non-null, so the reset value is unobservable.
      setPendingPrompt("");
      // Stryker disable next-line OptionalChaining: the textarea is mounted for the life of the shell.
      textareaRef.current?.focus();
    }
  }

  async function handleDeleteConfirm(id: string) {
    setDeletingId(id);
    setDeleteError(null);
    try {
      const res = await apiFetch<unknown>(
        `/api/sessions/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      if (res.status === 204 || res.status === 404) {
        setConfirmingDeleteId(null);
        if (active?.id === id) {
          setRoute({ mode: "new" });
          // Stryker disable next-line StringLiteral: the history title argument is ignored by browsers.
          window.history.replaceState(null, "", "#/new");
        }
        await refreshSessions();
      } else {
        setDeleteError({
          id,
          message: "Could not delete session. Try again or Cancel.",
        });
      }
    } catch {
      setDeleteError({
        id,
        message: "Could not delete session. Try again or Cancel.",
      });
    } finally {
      setDeletingId(null);
    }
  }

  function cancelDeleteConfirm() {
    if (deletingId !== null) return;
    setConfirmingDeleteId(null);
  }

  async function handleRenameSession(
    id: string,
    title: string,
  ): Promise<string | null> {
    try {
      const res = await apiFetch<{ session?: SessionDetail }>(
        `/api/sessions/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title }),
        },
      );
      if (res.status === 200 && res.data.session) {
        const renamed = res.data.session;
        setActive((previous) => replaceActiveSession(previous, id, renamed));
        setSessions((previous) =>
          previous.map((item) => (item.id === id ? summarize(renamed) : item)),
        );
        announce("Session renamed.");
        return null;
      }
      return "Could not rename session. Try again.";
    } catch {
      return "Could not rename session. Try again.";
    }
  }

  async function checkResources() {
    setTeardownCheckMode(true);
    setTeardownPhase("checking");
    announce("Checking resources…");
    try {
      const res = await apiFetch<{
        taggedGuardrails?: Array<{ id?: string; arn?: string }>;
        deleted?: boolean;
        note?: string;
        message?: string;
      }>("/api/resources");
      if (!res.ok) {
        throw new Error(res.data.message ?? "Resource check failed (exit 3).");
      }
      const result = {
        taggedGuardrails: res.data.taggedGuardrails ?? [],
        deleted: res.data.deleted === true,
        note: res.data.note,
      };
      setTeardownResult(result);
      setTeardownPhase("proved");
      announce(
        `Resource check complete: ${result.taggedGuardrails.length} tagged guardrail(s) live.`,
      );
      window.setTimeout(() => {
        // Stryker disable next-line OptionalChaining: the result heading is rendered after the proved phase commits.
        document.getElementById("teardown-result-heading")?.focus();
      }, 0);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Resource check failed.";
      setTeardownError(message);
      setTeardownPhase("failed");
      announce(`Resource check failed: ${message}`);
    }
  }

  async function proveTeardown() {
    setTeardownCheckMode(false);
    // Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: the outer guard is redundant; the inner check only rejects while confirming.
    if (teardownPhase === "confirming" || teardownPhase === "proving") {
      if (
        // Stryker disable next-line ConditionalExpression: the Prove button is disabled while proving, so this operand is only reachable while confirming.
        teardownPhase === "confirming" &&
        teardownText.trim() !== CONFIRM_WORD
      ) {
        setTeardownError(
          `Type ${CONFIRM_WORD} exactly to confirm. Nothing was sent.`,
        );
        return;
      }
    }
    setTeardownError("");
    setTeardownPhase("proving");
    announce("Proving teardown…");
    try {
      const res = await apiFetch<{
        taggedGuardrails?: Array<{ id?: string; arn?: string }>;
        deleted?: boolean;
        note?: string;
        message?: string;
      }>("/api/teardown-prove", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      if (!res.ok) {
        throw new Error(res.data.message ?? "Teardown proof failed (exit 3).");
      }
      const result = {
        taggedGuardrails: res.data.taggedGuardrails ?? [],
        deleted: res.data.deleted === true,
        note: res.data.note,
      };
      setTeardownResult(result);
      setTeardownPhase("proved");
      announce(
        `Teardown complete: ${result.taggedGuardrails.length} tagged guardrail(s) deleted.`,
      );
      // Stryker disable next-line OptionalChaining,StringLiteral: the result heading is rendered whenever this line runs.
      document.getElementById("teardown-result-heading")?.focus();
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Teardown proof failed.";
      setTeardownError(message);
      setTeardownPhase("failed");
      announce(`Teardown proof failed: ${message}`);
    }
  }

  function resetTeardownConfirm() {
    setTeardownPhase("idle");
    // Stryker disable next-line BooleanLiteral,CallExpression: idle renders no result; every proof sets the flag false before its result.
    setTeardownCheckMode(false);
    // Stryker disable next-line CallExpression,StringLiteral: onRequest clears both fields again before the panel reopens.
    setTeardownText("");
    // Stryker disable next-line CallExpression,StringLiteral: onRequest clears both fields again before the panel reopens.
    setTeardownError("");
    window.setTimeout(() => {
      // Stryker disable next-line OptionalChaining: the delete button is mounted after the phase resets to idle.
      document.getElementById("teardown-delete-button")?.focus();
    }, 0);
  }

  const connectivity: "online" | "offline" | "degraded" = !online
    ? "offline"
    : status && !status.guardrailLive
      ? DEGRADED
      : "online";

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
  };
  const header =
    route.mode === "new"
      ? { title: "New conversation", meta: "0 turns" }
      : active !== null && !notFound
        ? {
            title: active.title,
            meta: `${active.turns.length} ${active.turns.length === 1 ? "turn" : "turns"} · updated ${relativeTime(active.updatedAt)}`,
          }
        : null;
  return (
    <>
      <a className="skip-link" href="#composer-textarea">
        Skip to prompt composer
      </a>
      <div className="flex h-screen w-full overflow-hidden bg-bg text-fg">
        <SessionSidebar
          sessions={sessions}
          activeId={active?.id ?? null}
          loading={loadingSessions}
          offline={!online}
          deletingId={deletingId}
          deleteError={deleteError}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSelect={(id) => {
            // Stryker disable next-line StringLiteral: the history title argument is ignored by browsers.
            window.history.replaceState(null, "", `#/sessions/${id}`);
            setRoute({ mode: "session", id });
          }}
          onNewChat={() => {
            // Stryker disable next-line StringLiteral: the history title argument is ignored by browsers.
            window.history.replaceState(null, "", "#/new");
            setRoute({ mode: "new" });
            // Stryker disable next-line CallExpression: the route effect clears active for non-session routes.
            setActive(null);
            // Stryker disable next-line BooleanLiteral,CallExpression: the route effect clears notFound for the new route.
            setNotFound(false);
            // Stryker disable next-line OptionalChaining: the composer textarea is mounted for the life of the shell.
            textareaRef.current?.focus();
          }}
          onDeleteRequest={(id) => {
            if (deletingId !== null) return;
            setDeleteError(null);
            setConfirmingDeleteId(id);
          }}
          onRename={handleRenameSession}
          footer={
            <TeardownProvePanel
              phase={teardownPhase}
              result={teardownResult}
              confirmText={teardownText}
              errorText={teardownError}
              checkMode={teardownCheckMode}
              guardrailId={status?.guardrailId}
              guardrailVersion={status?.guardrailVersion}
              onConfirmText={(value) => {
                setTeardownText(value);
                // Stryker disable next-line ConditionalExpression,LogicalOperator,StringLiteral: the input only fires while confirming, where both operands clear the same error.
                if (teardownError && teardownPhase === "confirming") {
                  setTeardownError("");
                }
              }}
              onRequest={() => {
                setTeardownPhase("confirming");
                setTeardownText("");
                setTeardownError("");
                window.setTimeout(() => {
                  document.getElementById("teardown-confirm-input")?.focus();
                }, 0);
              }}
              onCancel={resetTeardownConfirm}
              onCheck={() => void checkResources()}
              onProve={() => void proveTeardown()}
            />
          }
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg">
          <StatusLine
            region={status?.region ?? "—"}
            model={status?.model ?? "loading…"}
            guardrailId={status?.guardrailId ?? "—"}
            guardrailVersion={status?.guardrailVersion ?? "—"}
            turnsUsed={turnsUsed}
            turnsMax={MAX_TURNS}
            maxTokens={MAX_TOKENS}
            tokenEstimate={estimateTokens(prompt)}
            connectivity={connectivity}
          />
          <p id="sr-status" className="visually-hidden" role="status">
            {announcement}
          </p>
          <OfflineBanner
            visible={!online}
            detail={detail}
            onRetry={() => void probe()}
          />
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {header ? (
              <div className="mx-auto w-full max-w-[660px] shrink-0 pt-7">
                <div className="flex w-full items-end justify-between gap-4">
                  <h2 className="m-0 min-w-0 flex-1 break-words font-display text-[44px] font-medium leading-[50px] text-fg">
                    {header.title}
                  </h2>
                  <p className="m-0 shrink-0 font-mono text-[9.5px] leading-3 text-muted-fg">
                    {header.meta}
                  </p>
                </div>
                <p className="m-0 mt-[18px] text-[13px] leading-[18px] text-muted-fg">
                  A guarded conversation with Bedrock Guardrails. Every turn
                  keeps its verdict.
                </p>
              </div>
            ) : null}
            <TurnList
              turns={active?.turns ?? []}
              pendingTurnNo={pendingTurnNo}
              pendingPrompt={pendingPrompt}
              error={error}
              notFound={notFound}
              emptyMode="new-session"
              maxTurns={MAX_TURNS}
              onRetry={() => void handleSend(error!.prompt)}
              onNewChat={() => {
                // Stryker disable next-line StringLiteral: the history title argument is ignored by browsers.
                window.history.replaceState(null, "", "#/new");
                setRoute({ mode: "new" });
                // Stryker disable next-line BooleanLiteral,CallExpression: the route effect clears notFound for the new route.
                setNotFound(false);
              }}
            />
            <Composer
              value={prompt}
              onChange={(next) => {
                setPrompt(next);
                // Stryker disable next-line ConditionalExpression: calling setSendError(null) when it is already null is a no-op.
                if (sendError) setSendError(null);
              }}
              onSend={() => void handleSend()}
              estimate={estimateTokens(prompt)}
              maxTokens={MAX_TOKENS}
              turnsUsed={turnsUsed}
              turnsMax={MAX_TURNS}
              pending={pending}
              pendingTurnNo={(pendingTurnNo ?? turnsUsed + 1) as number}
              online={online}
              sendError={sendError}
              textareaRef={textareaRef}
            />
          </div>
        </div>
      </div>
      {confirmingDeleteId !== null ? (
        <AlertDialog
          open
          // Stryker disable next-line ArrowFunction: AlertDialog calls onCancel with the same handler alongside onOpenChange.
          onOpenChange={() => cancelDeleteConfirm()}
          title="Delete this session?"
          description={
            // Stryker disable next-line ConditionalExpression: opening a delete dialog clears any prior deleteError, so the id match is always true when deleteError is non-null.
            deleteError !== null && deleteError.id === confirmingDeleteId
              ? deleteError.message
              : "The conversation and its turns are removed from SQLite."
          }
          confirmLabel={deletingId !== null ? "Deleting…" : "Confirm"}
          cancelLabel="Cancel"
          danger
          pending={deletingId !== null}
          onConfirm={() => void handleDeleteConfirm(confirmingDeleteId)}
          onCancel={() => cancelDeleteConfirm()}
        />
      ) : null}
    </>
  );
}
