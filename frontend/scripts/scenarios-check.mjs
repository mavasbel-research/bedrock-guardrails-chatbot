// Scenario traceability gate: every scenario id in scripts/scenarios.json must
// appear in its tier's tests, and every scenario with requiresNegative must have
// at least one test titled "negative: ..." inside its describe block.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const manifest = JSON.parse(readFileSync("scripts/scenarios.json", "utf8"));
if (process.argv.includes("--self-test")) {
  // Self-test: drop one mapping and prove the gate reports it as a gap.
  manifest.scenarios[0] = { ...manifest.scenarios[0], id: "F-Z99" };
}
const failures = [];

function filesIn(path) {
  const stat = statSync(path);
  if (stat.isFile()) return [path];
  return readdirSync(path).flatMap((entry) => filesIn(join(path, entry)));
}

function describeBlocks(tier, id) {
  const files = filesIn(manifest.suites[tier]).filter((f) =>
    /\.test\.tsx?$|\.spec\.ts$/.test(f),
  );
  const blocks = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const lines = source.split("\n");
    const head = new RegExp(`^\\s*(?:describe|test)\\(["\`]${id}\\b`);
    for (let i = 0; i < lines.length; i += 1) {
      if (!head.test(lines[i])) continue;
      if (lines[i].includes("describe(")) {
        const body = [];
        let j = i + 1;
        while (j < lines.length && !/^}\);?$/.test(lines[j])) {
          body.push(lines[j]);
          j += 1;
        }
        blocks.push({ file, kind: "describe", body: body.join("\n") });
      } else {
        blocks.push({ file, kind: "test", body: lines[i] });
      }
    }
  }
  return blocks;
}

for (const scenario of manifest.scenarios) {
  const blocks = describeBlocks(scenario.tier, scenario.id);
  if (blocks.length === 0) {
    failures.push(`${scenario.id} (${scenario.tier}): no test found`);
    continue;
  }
  if (scenario.tier === "unit" || scenario.tier === "component") {
    const titles = blocks.flatMap((b) =>
      [...b.body.matchAll(/\bit\("([^"]+)"/g)].map((m) => m[1]),
    );
    const pos = titles.filter((t) => !/^negative/i.test(t)).length;
    const neg = titles.filter((t) => /^negative/i.test(t)).length;
    if (scenario.id === "F-U02") {
      if (neg < 1) failures.push(`${scenario.id}: expects a negative test`);
    } else {
      if (pos < 1) failures.push(`${scenario.id}: no positive test`);
      if (scenario.requiresNegative && neg < 1)
        failures.push(`${scenario.id}: no negative test`);
    }
  } else if (scenario.tier === "e2e" || scenario.tier === "visual") {
    for (const b of blocks) {
      if (b.kind !== "test")
        failures.push(`${scenario.id}: expected a test() title`);
    }
  }
}

if (failures.length > 0) {
  console.error(`scenarios check: ${failures.length} gap(s)`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(
  `scenarios check: ${manifest.scenarios.length} scenarios, 0 gaps` +
    (process.argv.includes("--self-test")
      ? " (unexpected: self-test should fail)"
      : ""),
);
