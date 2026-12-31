import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTheme, resolveTheme } from "../../src/theme";

function stubMatchMedia(options: { matches: boolean } | "throw"): void {
  const matcher = (query: string): MediaQueryList => {
    if (options === "throw") throw new Error("matchMedia unavailable");
    return {
      matches: options.matches && query === "(prefers-color-scheme: light)",
    } as MediaQueryList;
  };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: matcher,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("F-U03 theme resolve and apply", () => {
  it("stored light wins over system preference", () => {
    window.localStorage.setItem("theme", "light");
    stubMatchMedia({ matches: false });
    expect(resolveTheme()).toBe("light");
  });

  it("stored dark wins over system preference", () => {
    window.localStorage.setItem("theme", "dark");
    stubMatchMedia({ matches: true });
    expect(resolveTheme()).toBe("dark");
  });

  it("absent storage resolves to system light preference", () => {
    stubMatchMedia({ matches: true });
    expect(resolveTheme()).toBe("light");
  });

  it("negative: invalid stored value falls back to system preference, never returns invalid", () => {
    window.localStorage.setItem("theme", "sepia");
    stubMatchMedia({ matches: true });
    expect(resolveTheme()).toBe("light");
  });

  it("negative: storage failure falls back to system preference", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    stubMatchMedia({ matches: true });
    expect(resolveTheme()).toBe("light");
  });

  it("negative: matchMedia failure fails closed to dark", () => {
    stubMatchMedia("throw");
    expect(resolveTheme()).toBe("dark");
  });

  it("negative: no matchMedia support fails closed to dark", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    expect(resolveTheme()).toBe("dark");
  });

  it("applyTheme sets dataset and persists the theme", () => {
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("theme")).toBe("light");
  });

  it("negative: applyTheme still sets dataset when storage write fails", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
