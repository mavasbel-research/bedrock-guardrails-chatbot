import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TurnCard } from "../../src/components/TurnCard";
import { TurnList } from "../../src/components/TurnList";
import { StatusLine } from "../../src/components/StatusLine";
import { SessionSidebar } from "../../src/components/SessionSidebar";
import { OfflineBanner } from "../../src/components/OfflineBanner";
import { Composer } from "../../src/components/Composer";
import { TeardownProvePanel } from "../../src/components/TeardownProvePanel";
import {
  AlertDialog,
  Button,
  Collapse,
  IconButton,
  Popover,
  Toggle,
  Tooltip,
} from "../../src/components/ui";

const noop = () => {};

describe("presentation snapshots pin every rendered attribute and class", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T12:00:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("Button variants, sizes, loading and disabled", () => {
    const { container } = render(
      <div>
        <Button>Primary</Button>
        <Button variant="ghost" size="sm">
          Ghost
        </Button>
        <Button variant="danger">Danger</Button>
        <Button loading>Busy</Button>
        <Button disabled>Off</Button>
        <Button type="submit" id="sub">
          Submit
        </Button>
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("IconButton, Toggle, Tooltip, Popover, Collapse", () => {
    const { container } = render(
      <div>
        <IconButton label="Delete" icon={<span>x</span>} />
        <IconButton
          label="Off"
          icon={<span>y</span>}
          variant="danger"
          disabled
        />
        <Toggle pressed label="Dark" onPressedChange={noop} />
        <Toggle pressed={false} label="Light" onPressedChange={noop} />
        <Tooltip content="Tip text">
          <span>target</span>
        </Tooltip>
        <Popover trigger="Open pop" title="Pop title">
          Pop body
        </Popover>
        <Collapse trigger="Details">Collapsed body</Collapse>
        <Collapse trigger="Open details" defaultOpen>
          Open body
        </Collapse>
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("AlertDialog open, danger and pending states render in the portal", () => {
    const first = render(
      <AlertDialog
        open
        onOpenChange={noop}
        title="Delete?"
        description="Desc"
        confirmLabel="Confirm"
        cancelLabel="Cancel"
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    expect(document.body.innerHTML).toMatchSnapshot("default");
    first.unmount();
    const second = render(
      <AlertDialog
        open
        onOpenChange={noop}
        title="Delete?"
        description="Desc"
        confirmLabel="Deleting…"
        cancelLabel="Cancel"
        danger
        pending
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    expect(document.body.innerHTML).toMatchSnapshot("pending-danger");
    second.unmount();
  });

  it("StatusLine across connectivity, theme and cap states", () => {
    const base = {
      region: "us-east-1",
      model: "amazon.nova-micro-v1:0",
      guardrailId: "95xday5c95ho",
      guardrailVersion: 1,
      turnsUsed: 1,
      turnsMax: 3,
      maxTokens: 512,
      onToggleTheme: noop,
    };
    const { container } = render(
      <div>
        <StatusLine {...base} connectivity="online" theme="dark" />
        <StatusLine {...base} connectivity="offline" theme="light" />
        <StatusLine
          {...base}
          connectivity="degraded"
          theme="dark"
          turnsUsed={3}
        />
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("TurnCard for every variant including masked placeholders", () => {
    const { container } = render(
      <div>
        <TurnCard turnNo={1} variant="safe" prompt="p" body="reply" />
        <TurnCard
          turnNo={2}
          variant="masked"
          prompt="p"
          body="mail {EMAIL} or {PHONE} or {OTHER}"
        />
        <TurnCard turnNo={3} variant="blocked" prompt="p" reason="DENIED" />
        <TurnCard turnNo={4} variant="pending" prompt="waiting" />
        <TurnCard
          turnNo={5}
          variant="error"
          prompt="boom"
          body="failed body"
          onRetry={noop}
        />
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("TurnCard safe without body and blocked without reason", () => {
    const { container } = render(
      <div>
        <TurnCard turnNo={1} variant="safe" prompt="p" body={null} />
        <TurnCard turnNo={2} variant="blocked" prompt="p" />
        <TurnCard turnNo={3} variant="error" prompt="e" body="b" />
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("TurnList not found, empty new, empty session and populated", () => {
    const base = {
      turns: [],
      pendingTurnNo: null,
      pendingPrompt: "",
      error: null,
      notFound: false,
      emptyMode: "new-session" as const,
      maxTurns: 3,
      onRetry: noop,
      onNewChat: noop,
    };
    const { container } = render(
      <div>
        <TurnList {...base} notFound />
        <TurnList {...base} />
        <TurnList {...base} emptyMode="session-empty" />
        <TurnList
          {...base}
          turns={[
            {
              seq: 1,
              prompt: "hello",
              reply: "world",
              classification: "safe",
              stopReason: "end_turn",
              createdAt: "2026-12-29T11:00:00.000Z",
            },
            {
              seq: 2,
              prompt: "again",
              reply: null,
              classification: "blocked",
              stopReason: "guardrail_intervened",
              createdAt: "2026-12-29T11:01:00.000Z",
            },
          ]}
          pendingTurnNo={3}
          pendingPrompt="pending text"
          error={{ turnNo: 3, prompt: "bad", message: "broke" }}
        />
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("SessionSidebar loading, offline, populated with every relative time bucket and errors", () => {
    const base = {
      sessions: [],
      activeId: null,
      loading: false,
      offline: false,
      deletingId: null,
      deleteError: null,
      onSelect: noop,
      onNewChat: noop,
      onDeleteRequest: noop,
      onRename: async () => null,
      onToggleTheme: noop,
    };
    const sessions = [
      {
        id: "a",
        title: "Just now",
        createdAt: "2026-12-29T11:59:30.000Z",
        updatedAt: "2026-12-29T11:59:30.000Z",
        turnCount: 1,
      },
      {
        id: "b",
        title: "Minutes",
        createdAt: "2026-12-29T11:55:00.000Z",
        updatedAt: "2026-12-29T11:55:00.000Z",
        turnCount: 2,
      },
      {
        id: "c",
        title: "Hours",
        createdAt: "2026-12-29T09:00:00.000Z",
        updatedAt: "2026-12-29T09:00:00.000Z",
        turnCount: 3,
      },
      {
        id: "d",
        title: "Days",
        createdAt: "2026-12-20T09:00:00.000Z",
        updatedAt: "2026-12-20T09:00:00.000Z",
        turnCount: 0,
      },
      {
        id: "e",
        title: "Bad date",
        createdAt: "nope",
        updatedAt: "nope",
        turnCount: 1,
      },
    ];
    const { container } = render(
      <div>
        <SessionSidebar {...base} loading />
        <SessionSidebar {...base} offline sessions={sessions.slice(0, 1)} />
        <SessionSidebar
          {...base}
          sessions={sessions}
          activeId="b"
          deletingId="c"
          deleteError={{ id: "d", message: "Could not delete session." }}
        />
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("OfflineBanner hidden and visible", () => {
    const { container } = render(
      <div>
        <OfflineBanner visible={false} detail="hidden" onRetry={noop} />
        <OfflineBanner visible detail="Server down." onRetry={noop} />
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("Composer normal, over cap, capped, pending, offline and keyed errors", () => {
    const ref = { current: null };
    const base = {
      value: "",
      onChange: noop,
      onSend: noop,
      estimate: 0,
      maxTokens: 512,
      turnsUsed: 0,
      turnsMax: 3,
      pending: false,
      pendingTurnNo: 1,
      online: true,
      sendError: null,
      textareaRef: ref,
    };
    const { container } = render(
      <div>
        <Composer {...base} value="hello" estimate={2} />
        <Composer {...base} value="big" estimate={600} />
        <Composer {...base} value="cap" turnsUsed={3} />
        <Composer {...base} value="wait" pending pendingTurnNo={2} />
        <Composer {...base} value="off" online={false} />
        <Composer
          {...base}
          value="err"
          sendError={{ key: "MAX_TOKENS", message: "too big" }}
        />
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });

  it("TeardownProvePanel idle, confirming, proving, proved with note, failed", () => {
    const base = {
      result: null,
      confirmText: "",
      errorText: "",
      onConfirmText: noop,
      onCheck: noop,
      onProve: noop,
      onRequest: noop,
      onCancel: noop,
    };
    const { container } = render(
      <div>
        <TeardownProvePanel {...base} phase="idle" />
        <TeardownProvePanel
          {...base}
          phase="confirming"
          confirmText="TEA"
          errorText="Type TEARDOWN exactly to confirm. Nothing was sent."
        />
        <TeardownProvePanel {...base} phase="proving" confirmText="TEARDOWN" />
        <TeardownProvePanel
          {...base}
          phase="proved"
          result={{
            taggedGuardrails: [{ id: "g-1" }],
            deleted: true,
            note: "done",
          }}
        />
        <TeardownProvePanel
          {...base}
          phase="proved"
          result={{ taggedGuardrails: [], deleted: false }}
        />
        <TeardownProvePanel {...base} phase="failed" errorText="boom" />
      </div>,
    );
    expect(container.innerHTML).toMatchSnapshot();
  });
});
