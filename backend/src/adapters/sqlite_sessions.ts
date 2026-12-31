// Outbound adapter: SessionPort over builtin node:sqlite (DatabaseSync).
// Owns one SQLite connection and the sessions/turns schema. No HTTP or
// domain validation here; the caller validates prompts, caps and ids.

import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { isBlocked } from "@/core/session";
import { CliError } from "@/core/ports";
import type {
  SessionPort,
  SessionRecord,
  SessionSummary,
  TurnClassification,
  TurnRecord,
} from "@/core/ports";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS turns (
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  reply TEXT,
  classification TEXT NOT NULL CHECK (classification IN ('safe','masked','blocked')),
  stop_reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (session_id, seq)
);
`;

export interface SqliteSessionAdapterOptions {
  now?: () => string;
  newId?: () => string;
}

interface SessionRow {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  turn_count: number;
}

interface TurnRow {
  seq: number;
  prompt: string;
  reply: string | null;
  classification: TurnClassification;
  stop_reason: string;
  created_at: string;
}

export class SqliteSessionAdapter implements SessionPort {
  private readonly db: DatabaseSync;
  private readonly now: () => string;
  private readonly newId: () => string;

  constructor(path: string, options: SqliteSessionAdapterOptions = {}) {
    this.now = options.now ?? (() => new Date().toISOString());
    this.newId = options.newId ?? (() => randomUUID());
    try {
      if (path !== ":memory:") {
        mkdirSync(dirname(resolve(path)), { recursive: true });
      }
      this.db = new DatabaseSync(path);
      this.db.exec("PRAGMA foreign_keys = ON;");
      this.db.exec(SCHEMA);
    } catch (error) {
      throw new CliError(
        3,
        `session store unavailable: ${path}: ${String(error)}`,
      );
    }
  }

  close(): void {
    this.db.close();
  }

  async create(input: {
    title: string;
    firstTurn: {
      prompt: string;
      reply: string | null;
      classification: TurnClassification;
      stopReason: string;
    };
  }): Promise<SessionRecord> {
    const id = this.newId();
    const timestamp = this.now();
    const first = input.firstTurn;
    const reply = isBlocked(first.classification) ? null : first.reply;
    this.transaction(() => {
      this.db
        .prepare(
          "INSERT INTO sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
        )
        .run(id, input.title, timestamp, timestamp);
      this.db
        .prepare(
          "INSERT INTO turns (session_id, seq, prompt, reply, classification, stop_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          id,
          1,
          first.prompt,
          reply,
          first.classification,
          first.stopReason,
          timestamp,
        );
    });
    return {
      id,
      title: input.title,
      createdAt: timestamp,
      updatedAt: timestamp,
      turnCount: 1,
      turns: [
        {
          seq: 1,
          prompt: first.prompt,
          reply,
          classification: first.classification,
          stopReason: first.stopReason,
          createdAt: timestamp,
        },
      ],
    };
  }

  async list(): Promise<SessionSummary[]> {
    const rows = this.db
      .prepare(
        `SELECT s.id, s.title, s.created_at, s.updated_at, COUNT(t.seq) AS turn_count
         FROM sessions s LEFT JOIN turns t ON t.session_id = s.id
         GROUP BY s.id
         ORDER BY s.updated_at DESC, s.id ASC`,
      )
      .all() as unknown as SessionRow[];
    return rows.map((row) => this.toSummary(row));
  }

  async get(id: string): Promise<SessionRecord | null> {
    const row = this.summaryRow(id);
    if (row === undefined) {
      return null;
    }
    return { ...this.toSummary(row), turns: this.turnsOf(id) };
  }

  async appendTurn(
    sessionId: string,
    turn: Omit<TurnRecord, "seq" | "createdAt">,
  ): Promise<SessionRecord | null> {
    const reply = isBlocked(turn.classification) ? null : turn.reply;
    const timestamp = this.now();
    const record = this.transaction((): SessionRecord | null => {
      if (this.sessionExists(sessionId) === false) {
        return null;
      }
      const next = this.db
        .prepare(
          "SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM turns WHERE session_id = ?",
        )
        .get(sessionId) as { next: number };
      this.db
        .prepare(
          "INSERT INTO turns (session_id, seq, prompt, reply, classification, stop_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          sessionId,
          next.next,
          turn.prompt,
          reply,
          turn.classification,
          turn.stopReason,
          timestamp,
        );
      this.db
        .prepare("UPDATE sessions SET updated_at = ? WHERE id = ?")
        .run(timestamp, sessionId);
      const row = this.summaryRow(sessionId) as unknown as SessionRow;
      return { ...this.toSummary(row), turns: this.turnsOf(sessionId) };
    });
    return record;
  }

  async rename(id: string, title: string): Promise<SessionRecord | null> {
    const timestamp = this.now();
    const renamed = this.transaction(() => {
      const result = this.db
        .prepare("UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?")
        .run(title, timestamp, id);
      return Number(result.changes) > 0;
    });
    if (!renamed) {
      return null;
    }
    const row = this.summaryRow(id) as unknown as SessionRow;
    return { ...this.toSummary(row), turns: this.turnsOf(id) };
  }

  async delete(id: string): Promise<boolean> {
    const changes = this.transaction(() => {
      const result = this.db
        .prepare("DELETE FROM sessions WHERE id = ?")
        .run(id);
      return Number(result.changes) > 0;
    });
    return changes;
  }

  private sessionExists(id: string): boolean {
    const row = this.db
      .prepare("SELECT 1 AS present FROM sessions WHERE id = ?")
      .get(id);
    return row !== undefined;
  }

  private summaryRow(id: string): SessionRow | undefined {
    return this.db
      .prepare(
        `SELECT s.id, s.title, s.created_at, s.updated_at, COUNT(t.seq) AS turn_count
         FROM sessions s LEFT JOIN turns t ON t.session_id = s.id
         WHERE s.id = ? GROUP BY s.id`,
      )
      .get(id) as unknown as SessionRow | undefined;
  }

  private turnsOf(id: string): TurnRecord[] {
    const rows = this.db
      .prepare(
        "SELECT seq, prompt, reply, classification, stop_reason, created_at FROM turns WHERE session_id = ? ORDER BY seq ASC",
      )
      .all(id) as unknown as TurnRow[];
    return rows.map((row) => ({
      seq: row.seq,
      prompt: row.prompt,
      reply: row.reply,
      classification: row.classification,
      stopReason: row.stop_reason,
      createdAt: row.created_at,
    }));
  }

  private toSummary(row: SessionRow): SessionSummary {
    return {
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      turnCount: Number(row.turn_count),
    };
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
