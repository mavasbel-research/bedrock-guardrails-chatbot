// Tier runner for `npm test -- --tier <unit|component|live|e2e>`.
// Accepts comma-separated tiers in plan order; every other value falls back
// to unit+component (offline only, never AWS). Each test file runs in its own
// `tsx --test` process, sequentially, so AWS tiers never race each other and
// the composition-root subprocesses in e2e see a stable tree.
import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const KNOWN_TIERS = ["unit", "component", "live", "e2e"];

function collect(dir, out) {
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries.sort()) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collect(full, out);
    } else if (entry.endsWith(".test.ts")) {
      out.push(full);
    }
  }
  return out;
}

function tierArg(argv) {
  const exact = argv.indexOf("--tier");
  if (exact >= 0 && argv[exact + 1] !== undefined) {
    return argv[exact + 1];
  }
  const prefixed = argv.find((arg) => arg.startsWith("--tier="));
  if (prefixed !== undefined) {
    return prefixed.slice("--tier=".length);
  }
  return "";
}

const root = resolve(
  process.argv[2] === "--cwd" ? process.argv[3] : process.cwd(),
);
const rawTier = tierArg(process.argv.slice(2));
const wanted = rawTier
  .split(",")
  .map((part) => part.trim())
  .filter((part) => part.length > 0);
const tiers =
  wanted.length > 0 && wanted.every((part) => KNOWN_TIERS.includes(part))
    ? wanted
    : ["unit", "component"];
const tsxBin = join(root, "node_modules", ".bin", "tsx");

let files = 0;
let failed = 0;
for (const tier of tiers) {
  const tierFiles = collect(join(root, "tests", tier), []);
  console.log(`run-tier: tier=${tier} files=${tierFiles.length}`);
  for (const file of tierFiles) {
    files += 1;
    const result = spawnSync(tsxBin, ["--test", file], { stdio: "inherit" });
    if ((result.status ?? 1) !== 0) {
      failed += 1;
      console.log(`run-tier: FAIL ${file}`);
    }
  }
}
console.log(
  `run-tier: tiers=${tiers.join(",")} files=${files} failed=${failed}`,
);
process.exit(failed === 0 ? 0 : 1);
