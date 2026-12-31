// Test-only ESM loader: resolves the `@/` tsconfig path alias to src/ and
// loads .ts as ESM with native type stripping (exact 1:1 line positions, no
// transpiler reflow). Compatibility shims, both behavior-preserving:
// - installs the standard CJS `require` (bound to the worktree root) when
//   the module scope has none, because src/adapters loads the AWS SDKs
//   lazily with `require` exactly as CJS would resolve them; bare
//   `@aws-sdk/*` specifiers resolve identically from the worktree root.
// - defines CJS-equivalent `__dirname` for src/adapters/env_config.ts, the
//   only src module using it; appended after the original source so every
//   original line number is preserved, adding no branches.
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
if (typeof globalThis.require === "undefined") {
  globalThis.require = createRequire(resolvePath(ROOT, "package.json"));
}

const SHIM_IMPORTS =
  '\nimport { fileURLToPath as __loaderF2P } from "node:url";\n' +
  'import { dirname as __loaderDir } from "node:path";\n' +
  "const __dirname = __loaderDir(__loaderF2P(import.meta.url));\n";

function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const candidate = resolvePath(ROOT, "src", specifier.slice(2));
    const target = existsSync(candidate) ? candidate : `${candidate}.ts`;
    return { url: pathToFileURL(target).href, shortCircuit: true };
  }
  const fallback = nextResolve(specifier, context);
  return { ...fallback, shortCircuit: true };
}

function load(url, context, nextLoad) {
  if (url.endsWith(".ts")) {
    let source = readFileSync(fileURLToPath(url), "utf8");
    if (url.endsWith("/adapters/env_config.ts")) {
      source += SHIM_IMPORTS;
    }
    return { format: "module-typescript", source, shortCircuit: true };
  }
  const fallback = nextLoad(url, context);
  return { ...fallback, shortCircuit: true };
}

registerHooks({ resolve, load });
