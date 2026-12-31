// Rejects raw colour values in component source: components use semantic
// Tailwind utilities / CSS variables only. Authority: design-system.md.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const roots = ["src/components", "src/App.tsx"];
const pattern = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/;
let hits = 0;

function scan(path) {
  if (statSync(path).isDirectory()) {
    for (const entry of readdirSync(path)) scan(join(path, entry));
    return;
  }
  if (!/\.(ts|tsx|css)$/.test(path)) return;
  readFileSync(path, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (pattern.test(line)) {
        console.log(`${path}:${i + 1}: raw colour value`);
        hits += 1;
      }
    });
}

for (const root of roots) scan(root);
process.exit(hits === 0 ? 0 : 1);
