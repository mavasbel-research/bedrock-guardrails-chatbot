import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("main.tsx mount-only static contract", () => {
  it("only mounts App through createRoot and does not contain feature logic", () => {
    const source = readFileSync(
      resolve(__dirname, "../../src/main.tsx"),
      "utf8",
    );
    expect(source).toContain("createRoot(root).render");
    expect(source).toContain("<App />");
    expect(source).not.toMatch(/fetch\(|apiFetch|useState|localStorage/);
  });
});
