// Test-only preload: when SIMULATE_MISSING_AWS_SDK=1, resolving
// @aws-sdk/client-bedrock-runtime or @aws-sdk/client-bedrock (and their
// subpaths) throws an Error with code MODULE_NOT_FOUND, exactly as a
// missing install would. Nothing on disk is renamed, so concurrent test
// processes are unaffected. Without the flag this preload does nothing.
import Module from "node:module";

const BLOCKED = ["@aws-sdk/client-bedrock-runtime", "@aws-sdk/client-bedrock"];

function blocked(request) {
  return BLOCKED.some(
    (name) => request === name || request.startsWith(`${name}/`),
  );
}

if (process.env.SIMULATE_MISSING_AWS_SDK === "1") {
  const original = Module._resolveFilename;
  Module._resolveFilename = function (request, ...rest) {
    if (typeof request === "string" && blocked(request)) {
      const error = new Error(`Cannot find module '${request}'`);
      error.code = "MODULE_NOT_FOUND";
      throw error;
    }
    return original.call(this, request, ...rest);
  };
}
