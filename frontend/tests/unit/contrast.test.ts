import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface Theme {
  [name: string]: string;
}

const css = readFileSync(
  resolve(import.meta.dirname, "../../src/styles/theme.css"),
  "utf8",
);

function parseTheme(theme: "light" | "dark"): Theme {
  const block = css.match(
    new RegExp(`:root\\[data-theme="${theme}"\\] \\{([^}]*)\\}`),
  );
  if (block === null) throw new Error(`theme ${theme} missing`);
  const vars: Theme = {};
  for (const m of block[1].matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
    vars[m[1]] = m[2].trim();
  }
  return vars;
}

function resolveVar(theme: Theme, value: string): string {
  const ref = value.match(/^var\(--([a-z0-9-]+)\)$/);
  return ref ? theme[ref[1]] : value;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  const lin = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const pairs: Array<[string, string]> = [
  ["fg", "bg"],
  ["fg", "surface"],
  ["on-surface", "surface"],
  ["muted-fg", "bg"],
  ["muted-fg", "surface"],
  ["accent", "bg"],
  ["accent", "surface"],
  ["on-accent", "accent"],
  ["danger-fg", "bg"],
  ["danger-fg", "surface"],
  ["on-danger", "danger-fg"],
  ["danger-fg", "delete-confirm-bg"],
  ["focus-ring", "bg"],
  ["focus-ring", "surface"],
];

describe("theme contrast", () => {
  for (const themeName of ["light", "dark"] as const) {
    const theme = parseTheme(themeName);
    for (const [text, ground] of pairs) {
      it(`${themeName}: --${text} on --${ground} is at least 4.5:1`, () => {
        const ratio = contrast(
          resolveVar(theme, theme[text]),
          resolveVar(theme, theme[ground]),
        );
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
