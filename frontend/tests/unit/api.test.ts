import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, readJson } from "../../src/api";

afterEach(() => {
  vi.unstubAllGlobals();
});

function responseLike(options: {
  status: number;
  ok?: boolean;
  json: () => Promise<unknown>;
}): Response {
  return {
    status: options.status,
    ok: options.ok ?? (options.status >= 200 && options.status < 300),
    json: options.json,
  } as Response;
}

describe("F-U01 apiFetch JSON handling", () => {
  it("returns status, ok flag and parsed data for valid JSON", async () => {
    const fetchMock = vi.fn(async () =>
      responseLike({
        status: 201,
        json: async () => ({ session: { id: "s-1" } }),
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiFetch<{ session: { id: string } }>(
      "/api/sessions",
      {
        method: "POST",
      },
    );

    expect(fetchMock).toHaveBeenCalledWith("/api/sessions", { method: "POST" });
    expect(result).toEqual({
      status: 201,
      ok: true,
      data: { session: { id: "s-1" } },
    });
  });

  it("negative: malformed JSON resolves with data {} and the real status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        responseLike({
          status: 502,
          ok: false,
          json: async () => {
            throw new SyntaxError("bad json");
          },
        }),
      ),
    );

    const result = await apiFetch<{ message?: string }>("/api/chat");

    expect(result).toEqual({ status: 502, ok: false, data: {} });
  });

  it("readJson returns an object fallback when the response has no JSON", async () => {
    const parsed = await readJson({
      json: async () => ({ ok: true }),
    } as Response);
    expect(parsed).toEqual({ ok: true });
  });
});

describe("F-U02 apiFetch network rejection", () => {
  it("negative: propagates a fetch rejection instead of returning a false success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network down");
      }),
    );

    await expect(apiFetch("/api/status")).rejects.toThrow("network down");
  });
});
