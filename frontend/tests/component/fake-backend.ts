import { vi } from "vitest";
import type {
  SessionDetail,
  SessionSummary,
  SessionTurn,
  StatusPayload,
} from "../../src/api";

export type SendStep =
  | {
      kind: "turn";
      classification: "safe" | "masked" | "blocked";
      reply?: string;
      stopReason?: string;
    }
  | { kind: "http"; status: number; data: Record<string, unknown> }
  | { kind: "network" };

export type TeardownStep =
  | { kind: "http"; status: number; data: Record<string, unknown> }
  | { kind: "network" }
  | { kind: "reject-string" };

export interface RecordedRequest {
  method: string;
  path: string;
  body: unknown;
  headers?: unknown;
}

export interface FakeBackendOptions {
  status?: StatusPayload;
  sessions?: SessionDetail[];
}

export class FakeBackend {
  requests: RecordedRequest[] = [];
  sessions: SessionDetail[];
  status: StatusPayload;
  statusHttp = 200;
  statusStatus: number | null = null;
  statusFails = false;
  listFails = false;
  listStatus = 200;
  listPayload: { sessions?: SessionSummary[] } | null = null;
  getFails = false;
  getStatusOverride: number | null = null;
  getGate: Promise<void> | null = null;
  sendScript: SendStep[] = [];
  deleteScript: Array<
    { status: number; data?: Record<string, unknown> } | "network"
  > = [];
  deleteGate: Promise<void> | null = null;
  listGate: Promise<void> | null = null;
  statusGate: Promise<void> | null = null;
  sendGate: Promise<void> | null = null;
  getPayloadOverride: unknown | null = null;
  getStatusBody: unknown = {};
  teardownGate: Promise<void> | null = null;
  teardownScript: TeardownStep[] = [];
  resourcesGate: Promise<void> | null = null;
  resourcesScript: TeardownStep[] = [];
  renameScript: TeardownStep[] = [];
  idCounter = 0;
  private turnCounter = 0;

  constructor(options: FakeBackendOptions = {}) {
    this.sessions = options.sessions ?? [];
    this.status = options.status ?? {
      credentialsPresent: true,
      guardrailLive: true,
      model: "amazon.nova-micro-v1:0",
      guardrailId: "95xday5c95ho",
      guardrailVersion: 1,
      region: "us-east-1",
    };
  }

  seed(options: {
    id: string;
    title?: string;
    turnCount?: number;
    classification?: "safe" | "masked" | "blocked";
    updatedAt?: string;
  }): SessionDetail {
    const count = options.turnCount ?? 1;
    const turns: SessionTurn[] = [];
    for (let i = 1; i <= count; i += 1) {
      const classification = options.classification ?? "safe";
      turns.push({
        seq: i,
        prompt: `seed prompt ${i}`,
        reply:
          classification === "blocked"
            ? null
            : classification === "masked"
              ? "masked {EMAIL}"
              : `seed reply ${i}`,
        classification,
        stopReason:
          classification === "safe" ? "end_turn" : "guardrail_intervened",
        createdAt: `2026-12-29T11:0${i}:00.000Z`,
      });
    }
    const session: SessionDetail = {
      id: options.id,
      title: options.title ?? `Session ${options.id}`,
      createdAt: "2026-12-29T11:00:00.000Z",
      updatedAt: options.updatedAt ?? "2026-12-29T11:59:00.000Z",
      turnCount: turns.length,
      turns,
    };
    this.sessions.push(session);
    return session;
  }

  private summaries(): SessionSummary[] {
    return this.sessions.map((session) => ({
      id: session.id,
      title: session.title,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      turnCount: session.turns.length,
    }));
  }

  private nextSend(
    prompt: string,
    session: SessionDetail | null,
  ): Record<string, unknown> {
    const step = this.sendScript.shift() ?? {
      kind: "turn" as const,
      classification: "safe" as const,
    };
    if (step.kind === "network") {
      throw new TypeError("network down");
    }
    if (step.kind === "http") {
      return { http: step.status, body: step.data };
    }
    const classification = step.classification;
    const reply =
      classification === "blocked"
        ? null
        : (step.reply ??
          (classification === "masked"
            ? "mail {EMAIL} or {PHONE}"
            : "safe reply"));
    const stopReason =
      step.stopReason ??
      (classification === "safe" ? "end_turn" : "guardrail_intervened");
    this.turnCounter += 1;
    const turn: SessionTurn = {
      seq: session ? session.turns.length + 1 : 1,
      prompt,
      reply,
      classification,
      stopReason,
      createdAt: `2026-12-29T12:00:0${this.turnCounter % 10}.000Z`,
    };
    if (session) {
      session.turns.push(turn);
      session.turnCount = session.turns.length;
      session.updatedAt = turn.createdAt;
      return { http: 201, body: { session } };
    }
    this.idCounter += 1;
    const created: SessionDetail = {
      id: `s-${this.idCounter}`,
      title: prompt.slice(0, 60),
      createdAt: turn.createdAt,
      updatedAt: turn.createdAt,
      turnCount: 1,
      turns: [turn],
    };
    this.sessions.push(created);
    return { http: 201, body: { session: created } };
  }

  private response(status: number, data: unknown) {
    return {
      status,
      ok: status >= 200 && status < 300,
      json: async () => data,
    };
  }

  fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = String(input);
    let body: unknown;
    if (typeof init?.body === "string" && init.body.length > 0) {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    this.requests.push({ method, path, body, headers: init?.headers });

    if (path === "/api/status" && method === "GET") {
      if (this.statusGate) await this.statusGate;
      if (this.statusFails) throw new TypeError("status down");
      if (this.statusStatus !== null) {
        return this.response(this.statusStatus, {});
      }
      return this.response(this.statusHttp, this.status);
    }

    if (path === "/api/sessions" && method === "GET") {
      if (this.listGate) await this.listGate;
      if (this.listFails) throw new TypeError("list down");
      if (this.listPayload !== null) {
        return this.response(this.listStatus, this.listPayload);
      }
      return this.response(this.listStatus, { sessions: this.summaries() });
    }

    if (path === "/api/sessions" && method === "POST") {
      if (this.sendGate) await this.sendGate;
      const prompt = (body as { prompt?: string }).prompt ?? "";
      const next = this.nextSend(prompt, null);
      if ("http" in next) {
        return this.response(next.http as number, next.body);
      }
      return this.response(201, {});
    }

    const messages = path.match(/^\/api\/sessions\/([^/]+)\/messages$/);
    if (messages && method === "POST") {
      if (this.sendGate) await this.sendGate;
      const session =
        this.sessions.find(
          (item) => item.id === decodeURIComponent(messages[1]),
        ) ?? null;
      const prompt = (body as { prompt?: string }).prompt ?? "";
      const next = this.nextSend(prompt, session);
      if ("http" in next) {
        return this.response(next.http as number, next.body);
      }
      return this.response(201, {});
    }

    const one = path.match(/^\/api\/sessions\/([^/]+)$/);
    if (one && method === "GET") {
      if (this.getGate) await this.getGate;
      if (this.getFails) throw new TypeError("session down");
      if (this.getPayloadOverride !== null) {
        return this.response(200, this.getPayloadOverride);
      }
      if (this.getStatusOverride !== null) {
        return this.response(this.getStatusOverride, this.getStatusBody);
      }
      const session = this.sessions.find(
        (item) => item.id === decodeURIComponent(one[1]),
      );
      return session
        ? this.response(200, { session })
        : this.response(404, {
            code: "NOT_FOUND",
            message: "session not found",
          });
    }
    if (one && method === "PATCH") {
      const step = this.renameScript.shift();
      if (step?.kind === "network") throw new TypeError("rename network");
      if (step?.kind === "reject-string") throw "rename failure";
      if (step?.kind === "http") return this.response(step.status, step.data);
      const session = this.sessions.find(
        (item) => item.id === decodeURIComponent(one[1]),
      );
      if (!session) {
        return this.response(404, {
          code: "NOT_FOUND",
          message: "session not found",
        });
      }
      session.title = ((body as { title?: string }).title ?? "").trim();
      session.updatedAt = "2026-12-29T12:30:00.000Z";
      return this.response(200, { session });
    }
    if (one && method === "DELETE") {
      if (this.deleteGate) await this.deleteGate;
      const step = this.deleteScript.shift() ?? { status: 204 };
      if (step === "network") throw new TypeError("delete network");
      if (step.status === 204 || step.status === 404) {
        const id = decodeURIComponent(one[1]);
        this.sessions = this.sessions.filter((item) => item.id !== id);
      }
      return this.response(step.status, step.data ?? {});
    }

    if (path === "/api/resources" && method === "GET") {
      if (this.resourcesGate) await this.resourcesGate;
      const step = this.resourcesScript.shift() ?? {
        kind: "http" as const,
        status: 200,
        data: {
          taggedGuardrails: [{ id: "95xday5c95ho" }],
          deleted: false,
          note: "check mode: nothing was deleted.",
        },
      };
      if (step.kind === "network") throw new TypeError("resources network");
      if (step.kind === "reject-string") throw "resources failure";
      return this.response(step.status, step.data);
    }

    if (path === "/api/teardown-prove" && method === "POST") {
      if (this.teardownGate) await this.teardownGate;
      const step = this.teardownScript.shift() ?? {
        kind: "http" as const,
        status: 200,
        data: { taggedGuardrails: [], deleted: false },
      };
      if (step.kind === "network") throw new TypeError("teardown network");
      if (step.kind === "reject-string") throw "string failure";
      return this.response(step.status, step.data);
    }

    return this.response(404, { code: "NOT_FOUND", message: "unknown path" });
  });

  install(): void {
    vi.stubGlobal("fetch", this.fetch);
  }

  requestsFor(method: string, path: string): RecordedRequest[] {
    return this.requests.filter(
      (item) => item.method === method && item.path === path,
    );
  }
}
