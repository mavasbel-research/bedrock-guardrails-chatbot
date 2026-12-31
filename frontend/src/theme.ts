export type Theme = "dark" | "light";
const KEY = "theme";

export function resolveTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored === "dark" || stored === "light") {
      return stored;
    }
  } catch {
    // Storage unavailable: fall through to OS preference.
  }
  try {
    if (window.matchMedia("(prefers-color-scheme: light)").matches) {
      return "light";
    }
  } catch {
    // matchMedia unavailable: fail closed to dark.
  }
  return "dark";
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // Storage unavailable; theme still applies to this load.
  }
}
