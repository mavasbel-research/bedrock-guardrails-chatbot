export interface SessionTurn {
  seq: number;
  prompt: string;
  reply: string | null;
  classification: "safe" | "masked" | "blocked";
  stopReason: string;
  createdAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turnCount: number;
}

export interface SessionDetail extends SessionSummary {
  turns: SessionTurn[];
}

export interface StatusPayload {
  credentialsPresent: boolean;
  guardrailLive: boolean;
  model: string;
  guardrailId: string;
  guardrailVersion: string | number;
  region: string;
}

export interface ApiError {
  code?: string;
  message?: string;
  key?: string;
  exitCode?: number;
}

export async function readJson<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; ok: boolean; data: T }> {
  const response = await fetch(path, init);
  const data = await readJson<T>(response);
  return { status: response.status, ok: response.ok, data };
}
