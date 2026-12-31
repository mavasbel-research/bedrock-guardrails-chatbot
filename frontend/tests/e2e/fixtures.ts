export const FIXTURE_PORT = 43123;
export const CONTROL_PORT = 43124;
export const BASE_URL = `http://127.0.0.1:${FIXTURE_PORT}`;
export const CONTROL_URL = `http://127.0.0.1:${CONTROL_PORT}`;
export const FIXED_NOW = "2026-12-20T20:30:00.000Z";
export const FIXED_CLOCK = new Date("2026-12-20T20:30:05.000Z");

export interface FixtureState {
  destroyCount: number;
  pendingCount: number;
  appRunning: boolean;
  failDelete: boolean;
  checkMode: boolean;
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw new Error(
      `fixture request failed: ${res.status} ${await res.text()}`,
    );
  }
  return (await res.json()) as T;
}

export async function control<T = { ok: boolean }>(
  path: string,
  method: "GET" | "POST" = "POST",
): Promise<T> {
  const res = await fetch(`${CONTROL_URL}${path}`, { method });
  return await readJson<T>(res);
}

export async function resetFixture(): Promise<void> {
  await control("/__test/reset");
}

export async function fixtureState(): Promise<FixtureState> {
  return await control<FixtureState>("/__test/state", "GET");
}

export async function stopFixture(): Promise<void> {
  await control("/__test/stop");
}

export async function startFixture(): Promise<void> {
  await control("/__test/start");
}

export async function failDeleteFixture(): Promise<void> {
  await control("/__test/fail-delete");
}

export async function checkModeFixture(): Promise<void> {
  await control("/__test/check-mode");
}

export async function releasePending(): Promise<void> {
  await control("/__test/release-pending");
}

export interface ApiResult<T> {
  status: number;
  data: T;
}

export async function api<T>(
  path: string,
  init?: RequestInit,
): Promise<ApiResult<T>> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  const data = (text.length === 0 ? null : JSON.parse(text)) as T;
  return { status: res.status, data };
}

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turnCount: number;
}
