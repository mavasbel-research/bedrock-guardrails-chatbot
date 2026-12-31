import { PencilSimple, ShieldCheck, Sun, Trash } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import type { SessionSummary } from "../api";
import { Button, IconButton, Toggle } from "./ui";

export interface SessionSidebarProps {
  sessions: SessionSummary[];
  activeId: string | null;
  loading: boolean;
  offline: boolean;
  deletingId: string | null;
  deleteError: { id: string; message: string } | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDeleteRequest: (id: string) => void;
  onRename: (id: string, title: string) => Promise<string | null>;
  theme?: "dark" | "light";
  onToggleTheme: () => void;
  footer?: ReactNode;
}

export function relativeTime(iso: string): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) {
    return "unknown time";
  }
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

const META = "m-0 font-mono text-[9.5px] leading-3 text-muted-fg";

export function SessionSidebar(props: SessionSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  // Stryker disable next-line StringLiteral: the input is unmounted until startRename sets the draft from the session title.
  const [draftTitle, setDraftTitle] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const theme = props.theme ?? "light";
  const toggleLabel =
    theme === "dark" ? "Switch to light theme" : "Switch to dark theme";

  function startRename(session: SessionSummary) {
    setEditingId(session.id);
    setDraftTitle(session.title);
  }

  function cancelRename() {
    setEditingId(null);
    setRenameError(null);
  }

  async function saveRename(id: string) {
    const title = draftTitle.trim();
    if (title.length === 0) {
      setRenameError({ id, message: "Title cannot be empty." });
      return;
    }
    setSavingId(id);
    setRenameError(null);
    const error = await props.onRename(id, title);
    setSavingId(null);
    if (error === null) {
      cancelRename();
    } else {
      setRenameError({ id, message: error });
    }
  }

  return (
    <aside className="flex w-[280px] shrink-0 flex-col gap-[14px] border border-border bg-panel p-5">
      <div className="flex items-center gap-[10px]">
        <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-accent-fill text-on-accent">
          <ShieldCheck size={17} aria-hidden="true" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          <h1 className="m-0 text-[15px] font-normal leading-5 text-fg">
            Guardrails
          </h1>
          <span className="-mr-px font-mono text-[8.5px] leading-3 tracking-wide text-muted-fg">
            PLAYGROUND · LOCAL
          </span>
        </div>
        <Toggle
          pressed={theme === "light"}
          onPressedChange={() => props.onToggleTheme()}
          label={toggleLabel}
          icon={<Sun size={14} aria-hidden="true" />}
        />
      </div>
      <nav
        aria-label="Sessions"
        className="flex min-h-0 flex-1 flex-col gap-[10px]"
      >
        <h2 className="visually-hidden">Sessions</h2>
        <Button
          variant="primary"
          aria-label="New chat"
          className="h-10 w-full justify-center rounded-[20px] px-3"
          onClick={props.onNewChat}
        >
          +&nbsp;&nbsp;New chat
        </Button>
        <span className="-mr-px font-mono text-[9px] leading-3 tracking-wide text-muted-fg">
          SESSIONS
        </span>
        {props.offline ? (
          <p className={`${META} sidebar-offline`}>
            Offline — deleting disabled
          </p>
        ) : null}
        {props.loading ? (
          <p className={META} aria-busy="true">
            Loading sessions…
          </p>
        ) : props.sessions.length === 0 ? (
          <p className={META}>No sessions yet</p>
        ) : (
          <ul
            className="sidebar-list m-0 flex list-none flex-col gap-1 overflow-y-auto p-0"
            aria-busy={props.loading}
          >
            {props.sessions.map((session) => {
              const active = session.id === props.activeId;
              const deleting = props.deletingId === session.id;
              const itemError =
                props.deleteError && props.deleteError.id === session.id
                  ? props.deleteError.message
                  : null;
              const editing = editingId === session.id;
              const saving = savingId === session.id;
              const titleError =
                renameError && renameError.id === session.id
                  ? renameError.message
                  : null;
              return (
                <li
                  key={session.id}
                  className={
                    "sidebar-item relative flex cursor-pointer items-center gap-2 rounded-[12px] p-[10px] " +
                    (active
                      ? "sidebar-item-active border-[1.5px] border-accent-fill bg-surface dark:bg-accent-soft"
                      : "border border-transparent hover:bg-sidebar-hover")
                  }
                  aria-current={active ? "true" : undefined}
                  onClick={(event) => {
                    if (editing) return;
                    if (
                      (event.target as HTMLElement).closest(
                        "button, input, textarea, select, a, form",
                      )
                    ) {
                      return;
                    }
                    props.onSelect(session.id);
                  }}
                >
                  {editing ? (
                    <form
                      className="flex min-w-0 flex-1 flex-col gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveRename(session.id);
                      }}
                    >
                      <input
                        aria-label="Session title"
                        type="text"
                        autoFocus
                        disabled={saving}
                        className="w-full rounded-control border border-border bg-surface p-2 font-mono text-[11px] text-fg"
                        value={draftTitle}
                        onChange={(event) => setDraftTitle(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            event.preventDefault();
                            cancelRename();
                          }
                        }}
                      />
                      {titleError ? (
                        <p
                          role="alert"
                          className="m-0 text-[10px] text-danger-fg"
                        >
                          {titleError}
                        </p>
                      ) : null}
                      <div className="flex gap-2">
                        <Button
                          type="submit"
                          size="sm"
                          aria-label="Save title"
                          disabled={saving}
                          className="h-[30px] rounded-[15px] px-3 text-[11px]"
                        >
                          Save
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label="Cancel rename"
                          disabled={saving}
                          className="h-[30px] rounded-[15px] px-3 text-[11px]"
                          onClick={cancelRename}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                        <button
                          type="button"
                          className="sidebar-item-title line-clamp-2 min-h-0 w-full cursor-pointer overflow-hidden border-0 bg-transparent p-0 text-left text-[13px] leading-[17px] text-fg"
                          title={session.title}
                          onClick={() => props.onSelect(session.id)}
                        >
                          {session.title}
                        </button>
                        <p className={META}>
                          {session.turnCount}{" "}
                          {session.turnCount === 1 ? "turn" : "turns"} ·{" "}
                          {relativeTime(session.updatedAt)}
                        </p>
                        {itemError ? (
                          <p
                            role="alert"
                            className="m-0 text-[10px] text-danger-fg"
                          >
                            {itemError}
                          </p>
                        ) : null}
                      </div>
                      <div className="relative z-10 flex shrink-0 items-center gap-1.5">
                        <IconButton
                          label="Rename session"
                          icon={<PencilSimple size={16} aria-hidden="true" />}
                          disabled={props.offline}
                          onClick={() => startRename(session)}
                        />
                        <IconButton
                          label={deleting ? "Deleting…" : "Delete"}
                          icon={<Trash size={16} aria-hidden="true" />}
                          disabled={props.offline || deleting}
                          onClick={() => props.onDeleteRequest(session.id)}
                        />
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>
      {props.footer}
    </aside>
  );
}
