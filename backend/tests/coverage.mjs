// Coverage gate: `npm run coverage -- --tier unit,e2e`.
// Runs the requested tiers with the exact toolchain
// `node --import tsx --experimental-test-coverage --test`, which maps V8
// ranges back onto the TypeScript sources without transpiler phantoms and
// merges the e2e CLI and server subprocess profiles (inherited
// NODE_V8_COVERAGE) into the parent report. Prints the
// full test output plus a per-file verdict, and exits 0 only when every
// src/**/*.ts file is present in the report (no exclusions) with 100 percent
// line AND branch coverage. Nothing is written into the repo.
import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import { join } from "node:path";

function tierArg(argv) {
  const exact = argv.indexOf("--tier");
  if (exact >= 0 && argv[exact + 1] !== undefined) {
    return argv[exact + 1];
  }
  const prefixed = argv.find((arg) => arg.startsWith("--tier="));
  if (prefixed !== undefined) {
    return prefixed.slice("--tier=".length);
  }
  return "unit,e2e";
}

const root = process.cwd();
const loader = join(root, "tests", "ts-loader.mjs");
const tiers = tierArg(process.argv.slice(2))
  .split(",")
  .map((part) => part.trim())
  .filter((part) => part.length > 0);
const testFiles = tiers.flatMap((tier) =>
  globSync(join("tests", tier, "**", "*.test.ts"), { cwd: root }).sort(),
);
if (testFiles.length === 0) {
  console.log("coverage: no test files collected");
  process.exit(1);
}
const expected = globSync(join("src", "**", "*.ts"), { cwd: root }).sort();
console.log(`coverage: tiers=${tiers.join(",")} files=${testFiles.length}`);

const run = spawnSync(
  process.execPath,
  ["--import", loader, "--experimental-test-coverage", "--test", ...testFiles],
  { encoding: "utf8", timeout: 1500000, maxBuffer: 256 * 1024 * 1024 },
);
process.stdout.write(run.stdout ?? "");
process.stderr.write(run.stderr ?? "");
if ((run.status ?? 1) !== 0) {
  console.log(`coverage: test run failed with status ${run.status}`);
  process.exit(1);
}

const rows = [];
const stack = [];
for (const line of (run.stdout ?? "").split("\n")) {
  const stripped = line.replace(/^ℹ/, "");
  if (!stripped.includes("|")) {
    continue;
  }
  const cells = stripped.split("|").map((cell) => cell.trim());
  if (cells.length < 5) {
    continue;
  }
  const indent = stripped.match(/^ */)?.[0].length ?? 0;
  const [name, linePct, branchPct] = cells;
  if (name === "file" || name === "all files") {
    continue;
  }
  const depth = Math.max(1, indent);
  stack.length = depth - 1;
  if (linePct === "" && branchPct === "") {
    stack.push(name);
    continue;
  }
  const file = [...stack, name].join("/");
  rows.push({ file, linePct, branchPct, raw: line.trim() });
}
const byFile = new Map(rows.map((row) => [row.file, row]));
const missing = expected.filter((file) => !byFile.has(file));
const gaps = rows.filter(
  (row) =>
    expected.includes(row.file) &&
    (row.linePct !== "100.00" || row.branchPct !== "100.00"),
);
for (const row of rows) {
  if (expected.includes(row.file)) {
    console.log(
      `coverage: file ${row.file} line=${row.linePct} branch=${row.branchPct}`,
    );
  }
}
if (missing.length > 0) {
  console.log(`coverage: MISSING FROM REPORT ${missing.join(", ")}`);
}
if (gaps.length > 0) {
  console.log(`coverage: GAPS ${gaps.map((row) => row.raw).join(" || ")}`);
}
if (missing.length === 0 && gaps.length === 0) {
  console.log(
    "coverage: PASS every src file present at lines=100 branches=100",
  );
  process.exit(0);
}
console.log("coverage: FAIL");
process.exit(1);
