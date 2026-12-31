// Contrast re-measurement on the built CSS source: every text/background pair
// must be >= 4.5:1 (relative-luminance formula). Parses the theme token
// blocks in frontend/src/styles/tokens.css so values cannot drift from measurement.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const css = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "frontend",
    "src",
    "styles",
    "tokens.css",
  ),
  "utf8",
);

function themeVars(theme) {
  const block = css.match(
    new RegExp(`:root\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`, "s"),
  );
  if (!block) throw new Error(`theme block missing: ${theme}`);
  const raw = {};
  for (const m of block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    raw[m[1]] = m[2].trim();
  }
  const vars = {};
  for (const [key, value] of Object.entries(raw)) {
    const ref = value.match(/^var\(--([\w-]+)\)$/);
    vars[key] = ref ? raw[ref[1]] : value;
  }
  return vars;
}

function channel(v) {
  v /= 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
function luminance(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const PAIRS = [
  ["fg", "bg"],
  ["on-surface", "surface"],
  ["muted-fg", "bg"],
  ["muted-fg", "surface"],
  ["on-accent", "accent"],
  ["danger-fg", "bg"],
  ["fg", "surface-2"],
  ["muted-fg", "surface-2"],
  ["fg", "sidebar-item-hover-bg"],
  ["muted-fg", "sidebar-item-hover-bg"],
  ["delete-confirm-fg", "delete-confirm-bg"],
];

let failed = 0;
for (const theme of ["dark", "light"]) {
  const vars = themeVars(theme);
  for (const [fg, bg] of PAIRS) {
    if (typeof vars[fg] !== "string" || typeof vars[bg] !== "string") {
      console.log(`FAIL ${theme} --${fg}/--${bg}: token missing from CSS`);
      failed += 1;
      continue;
    }
    const r = ratio(vars[fg], vars[bg]);
    const ok = r >= 4.5;
    console.log(
      `${ok ? "PASS" : "FAIL"} ${theme} --${fg} ${vars[fg]} on --${bg} ${vars[bg]} = ${r.toFixed(2)}:1`,
    );
    if (!ok) failed += 1;
  }
}
if (failed > 0) {
  console.log(`contrast: ${failed} pair(s) below 4.5:1`);
  process.exit(1);
}
console.log("contrast: all pairs >= 4.5:1");
