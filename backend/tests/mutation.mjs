// Mutation gate: `npm run mutation -- --tier unit,e2e`.
// A small operator-based mutator over src. Each mutant names its killing
// tier: unit mutants run the full unit suite (no AWS); e2e mutants run only
// tests/e2e/cli-offline.test.ts and tests/e2e/server-offline.test.ts (CLI
// and server subprocesses, no Converse calls, no control-plane calls),
// because every e2e mutant below sits on a line those offline suites cover.
// Lines that need real AWS (the server 403 blocked arm, teardown-prove
// deleted:false) are mutated in the unit tier instead, through the same
// code with injected fakes. Score per tier is
// (killed + timeout) / total; the gate exits 0 only with zero survivors.
// Every file is restored and verified after each run.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const UNIT_MUTANTS = [
  {
    id: "U01",
    file: "src/core/config.ts",
    find: 'awsRegion: "us-east-1",',
    replace: 'awsRegion: "us-east-2",',
    why: "defaults test pins the documented region",
  },
  {
    id: "U02",
    file: "src/core/config.ts",
    find: "/^[a-z]{2}-[a-z-]+-\\d$/",
    replace: "/^[a-z]{3}-[a-z-]+-\\d$/",
    why: "S6 override test needs the two-letter region prefix",
  },
  {
    id: "U03",
    file: "src/core/config.ts",
    find: "if (!Number.isInteger(parsed) || parsed < 1) {",
    replace: "if (!Number.isInteger(parsed) || parsed < 0) {",
    why: "zero-cap tests need the < 1 bound",
  },
  {
    id: "U04",
    file: "src/core/config.ts",
    find: "allowlist.textModels.length > 0 &&",
    replace: "allowlist.textModels.length >= 0 &&",
    why: "empty-allowlist test needs the non-empty guard",
  },
  {
    id: "U05",
    file: "src/core/config.ts",
    find: 'if (guardrailPiiAction !== "mask" && guardrailPiiAction !== "block") {',
    replace:
      'if (guardrailPiiAction !== "mask" || guardrailPiiAction !== "block") {',
    why: "mask/block override tests need the conjunction",
  },
  {
    id: "U06",
    file: "src/core/caps.ts",
    find: "if (turns > config.maxTurns) {",
    replace: "if (turns >= config.maxTurns) {",
    why: "boundary test passes exactly at the cap",
  },
  {
    id: "U07",
    file: "src/core/caps.ts",
    find: "return Math.max(1, Math.ceil(text.length / 4));",
    replace: "return Math.min(1, Math.ceil(text.length / 4));",
    why: "estimator tests need the minimum of 1",
  },
  {
    id: "U08",
    file: "src/core/caps.ts",
    find: "if (estimated > config.maxTokens) {",
    replace: "if (estimated >= config.maxTokens) {",
    why: "boundary test passes exactly at the token cap",
  },
  {
    id: "U09",
    file: "src/core/classify.ts",
    find: 'if (result.stopReason === "guardrail_intervened") {',
    replace: 'if (result.stopReason !== "guardrail_intervened") {',
    why: "blocked/masked tests need the intervention check",
  },
  {
    id: "U10",
    file: "src/core/classify.ts",
    find: "const PLACEHOLDER = /\\{[A-Z][A-Z_]*\\}/;",
    replace: "const PLACEHOLDER = /\\{[a-z][a-z_]*\\}/;",
    why: "masked tests need the uppercase placeholder shape",
  },
  {
    id: "U11",
    file: "src/core/ports.ts",
    find: "return new CliError(2, `${key}: ${message}`, key);",
    replace: "return new CliError(4, `${key}: ${message}`, key);",
    why: "exit-code tests pin badInput to 2",
  },
  {
    id: "U12",
    file: "src/core/ports.ts",
    find: "return new CliError(4, message);",
    replace: "return new CliError(2, message);",
    why: "exit-code tests pin complianceFailure to 4",
  },
  {
    id: "U13",
    file: "src/core/teardown.ts",
    find: "clean: after.length === 0,",
    replace: "clean: after.length !== 0,",
    why: "teardown validation tests need the emptiness check",
  },
  {
    id: "U14",
    file: "src/core/teardown.ts",
    find: "deletedCount: Math.max(0, before.length - after.length),",
    replace: "deletedCount: Math.min(0, before.length - after.length),",
    why: "growth test needs the non-negative floor",
  },
  {
    id: "U15",
    file: "src/adapters/bedrock_chat.ts",
    find: 'trace: "enabled",',
    replace: 'trace: "disabled",',
    why: "converse-input test pins trace enabled",
  },
  {
    id: "U16",
    file: "src/adapters/bedrock_chat.ts",
    find: 'const stopReason = response.stopReason ?? "unknown";',
    replace: 'const stopReason = response.stopReason ?? "end_turn";',
    why: "malformed-response test needs the unknown fallback",
  },
  {
    id: "U17",
    file: "src/adapters/bedrock_chat.ts",
    find: 'throw new CliError(3, denialMessage("bedrock:Converse", config));',
    replace:
      'throw new CliError(4, denialMessage("bedrock:Converse", config));',
    why: "denial tests pin the exit code to 3",
  },
  {
    id: "U18",
    file: "src/adapters/bedrock_chat.ts",
    find: '.map((block) => block.text ?? "")',
    replace: '.map((block) => block.text ?? "?")',
    why: "missing-block test needs the empty fallback",
  },
  {
    id: "U19",
    file: "src/adapters/bedrock_chat.ts",
    find: '.join("")\n    .trim();',
    replace: '.join("");',
    why: "trim test needs the surrounding whitespace removed",
  },
  {
    id: "U20",
    file: "src/adapters/bedrock_guardrail.ts",
    find: '.map((tag) => [tag.key as string, tag.value ?? ""])',
    replace: '.map((tag) => [tag.key as string, tag.value ?? "?"])',
    why: "valueless-tag test needs the empty fallback",
  },
  {
    id: "U21",
    file: "src/adapters/env_config.ts",
    find: 'const index = trimmed.indexOf("=");',
    replace: 'const index = trimmed.indexOf("==");',
    why: "dotenv tests need the first-equals split",
  },
  {
    id: "U22",
    file: "src/adapters/env_config.ts",
    find: "value = value.slice(1, -1);",
    replace: "value = value.slice(1);",
    why: "quoted-value tests need both quotes stripped",
  },
  {
    id: "U23",
    file: "src/adapters/env_config.ts",
    find: 'if (value !== undefined && value !== "") {',
    replace: "if (value !== undefined) {",
    why: "precedence test needs empty env to keep the file value",
  },
  {
    id: "U24",
    file: "src/server/app.ts",
    find: "if (maxTokensRaw > deps.config.maxTokens) {",
    replace: "if (maxTokensRaw >= deps.config.maxTokens) {",
    why: "UC5 exact-cap test passes maxTokens equal to the server cap",
  },
  {
    id: "U25",
    file: "src/server/app.ts",
    find: "sendJson(res, 403, {",
    replace: "sendJson(res, 400, {",
    why: "UC2 blocked test pins 403 for the exit-4 classification",
  },
  {
    id: "U26",
    file: "src/server/app.ts",
    find: "deleted: false,",
    replace: "deleted: true,",
    why: "UC4 teardown-prove test pins deleted false",
  },
  {
    id: "U27",
    file: "src/server/app.ts",
    find: "sendJson(res, 405, {",
    replace: "sendJson(res, 404, {",
    why: "wrong-method test pins 405 apart from 404",
  },
  {
    id: "U28",
    file: "src/server/app.ts",
    find: "if (size > MAX_BODY_BYTES) {",
    replace: "if (size >= MAX_BODY_BYTES) {",
    why: "exact 1 MiB body test needs the strict bound",
  },
  {
    id: "U29",
    file: "src/server/app.ts",
    find: "(guardrail) => guardrail.id === deps.config.guardrailId,",
    replace: "(guardrail) => guardrail.id !== deps.config.guardrailId,",
    why: "UC6 status tests: only the configured id makes the guardrail live",
  },
  {
    id: "U30",
    file: "src/server/app.ts",
    find: "credentialsPresent: deps.credentialsPresent,",
    replace: "credentialsPresent: true,",
    why: "UC6 status test reports credentialsPresent false",
  },
  {
    id: "U31",
    file: "src/server/app.ts",
    find: 'if (env[key] !== undefined && env[key] !== "") {',
    replace: 'if (env[key] !== undefined || env[key] !== "") {',
    why: "empty fallback credential values count as absent",
  },
  {
    id: "U32",
    file: "src/server/app.ts",
    find: 'if (result.classification === "blocked") {',
    replace: 'if (result.classification !== "blocked") {',
    why: "UC1/UC2 tests need the blocked arm only for blocked results",
  },
  {
    id: "U33",
    file: "src/server/errors.ts",
    find: "status: 403,",
    replace: "status: 400,",
    why: "exit-4 mapping test pins 403",
  },
  {
    id: "U34",
    file: "src/server/errors.ts",
    find: "if (error.exitCode === 2) {",
    replace: "if (error.exitCode === 3) {",
    why: "exit-2 and exit-3 mapping tests pin 400 and 502",
  },
  {
    id: "U35",
    file: "src/server/transport.ts",
    find: "port < 1 || port > 65535",
    replace: "port < 1 || port > 65536",
    why: "bad-PORT test rejects 65536",
  },
  {
    id: "U36",
    file: "src/server/transport.ts",
    find: 'if (!isLoopbackHost(host) && source[NON_LOOPBACK_CONFIRM_KEY] !== "1") {',
    replace:
      'if (!isLoopbackHost(host) || source[NON_LOOPBACK_CONFIRM_KEY] !== "1") {',
    why: "loopback hosts start without ALLOW_NON_LOOPBACK",
  },
  {
    id: "U37",
    file: "src/server/transport.ts",
    find: "return /^127(\\.\\d{1,3}){3}$/.test(normalized);",
    replace: "return /^127(\\.\\d{1,3}){2}$/.test(normalized);",
    why: "loopback test accepts four-octet 127.x addresses",
  },
  {
    id: "U38",
    file: "src/server/app.ts",
    find: 'return override !== undefined && override !== ""',
    replace: 'return override !== undefined || override !== ""',
    why: "UC6 empty-override test falls back to the home files",
  },
  {
    id: "U39",
    file: "src/server/app.ts",
    find: ': path.join(home, ".aws", name);',
    replace: ": path.join(home, name);",
    why: "UC6 default-path tests pin <home>/.aws/<name>",
  },
  {
    id: "U40",
    file: "src/server/app.ts",
    find: 'files.exists(sharedFilePath(env, "AWS_CONFIG_FILE", home, "config")) ||',
    replace:
      'files.exists(sharedFilePath(env, "AWS_CONFIG_FILE", home, "config")) &&',
    why: "UC6 single-file tests need either file to count",
  },
  {
    id: "U41",
    file: "src/server/app.ts",
    find: 'sharedFilePath(env, "AWS_SHARED_CREDENTIALS_FILE", home, "credentials"),',
    replace:
      'sharedFilePath(env, "AWS_SHARED_CREDENTIALS_FILE", home, "config"),',
    why: "UC6 credentials-file test pins the credentials name",
  },
  {
    id: "U42",
    file: "src/server/app.ts",
    find: "  exists: fs.existsSync,",
    replace: "  exists: () => false,",
    why: "default-seam test needs the real existence check",
  },
  {
    id: "U43",
    file: "src/server/app.ts",
    find: "  home: os.homedir,",
    replace: '  home: () => "/nonexistent-home",',
    why: "default-seam test compares against the real home .aws files",
  },
];

const COMPONENT_MUTANTS = [
  {
    id: "S01",
    file: "src/core/session.ts",
    find: 'title.replace(/\\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH);',
    replace:
      'title.replace(/\\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH - 1);',
    why: "UC7 title keeps exactly 60 chars",
  },
  {
    id: "S02",
    file: "src/core/session.ts",
    find: 'title.replace(/\\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH);',
    replace: 'title.replace(/ +/g, " ").trim().slice(0, TITLE_MAX_LENGTH);',
    why: "UC7 tabs/newlines collapse",
  },
  {
    id: "S03",
    file: "src/core/session.ts",
    find: 'title.replace(/\\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH);',
    replace: 'title.replace(/\\s+/g, " ").slice(0, TITLE_MAX_LENGTH);',
    why: "UC7 leading/trailing trimmed",
  },
  {
    id: "S04",
    file: "src/core/session.ts",
    find: "return turns.length + 1;",
    replace: "return turns.length;",
    why: "UC9 nextTurnNumber 1-based",
  },
  {
    id: "S05",
    file: "src/core/session.ts",
    find: "if (maxTurns <= 0) {",
    replace: "if (maxTurns < 0) {",
    why: "UC9 maxTurns 0 gives no history",
  },
  {
    id: "S06",
    file: "src/core/session.ts",
    find: "const answered = turns.filter((turn) => turn.reply !== null);",
    replace: "const answered = turns.filter(() => true);",
    why: "UC9 blocked turn skipped from history",
  },
  {
    id: "S07",
    file: "src/core/session.ts",
    find: "const window = answered.slice(-maxTurns);",
    replace: "const window = answered.slice(-maxTurns + 1);",
    why: "UC9 last-N window size",
  },
  {
    id: "S08",
    file: "src/core/session.ts",
    find: "return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(",
    replace:
      "return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(",
    why: "UC8 version nibble 4 required",
  },
  {
    id: "S09",
    file: "src/core/session.ts",
    find: 'return classification === "blocked";',
    replace: 'return classification !== "blocked";',
    why: "UC7 isBlocked only blocked",
  },
  {
    id: "S10",
    file: "src/adapters/sqlite_sessions.ts",
    find: "const reply = isBlocked(first.classification) ? null : first.reply;",
    replace: "const reply = first.reply;",
    why: "UC7 blocked create stores NULL reply",
  },
  {
    id: "S11",
    file: "src/adapters/sqlite_sessions.ts",
    find: "const reply = isBlocked(turn.classification) ? null : turn.reply;",
    replace: "const reply = turn.reply;",
    why: "UC9 blocked append stores NULL reply",
  },
  {
    id: "S12",
    file: "src/adapters/sqlite_sessions.ts",
    find: "ORDER BY s.updated_at DESC, s.id ASC",
    replace: "ORDER BY s.updated_at ASC, s.id ASC",
    why: "UC8 list orders updatedAt DESC",
  },
  {
    id: "S13",
    file: "src/adapters/sqlite_sessions.ts",
    find: "ORDER BY seq ASC",
    replace: "ORDER BY seq DESC",
    why: "UC8 turns ascending seq",
  },
  {
    id: "S14",
    file: "src/adapters/sqlite_sessions.ts",
    find: '        .prepare("DELETE FROM sessions WHERE id = ?")\n        .run(id);\n      return Number(result.changes) > 0;',
    replace:
      '        .prepare("DELETE FROM sessions WHERE id = ?")\n        .run(id);\n      return Number(result.changes) >= 0;',
    why: "UC10 delete unknown false",
  },
  {
    id: "S15",
    file: "src/adapters/sqlite_sessions.ts",
    find: "mkdirSync(dirname(resolve(path)), { recursive: true });",
    replace: "mkdirSync(dirname(resolve(path)), { recursive: false });",
    why: "UC7 sqlite creates missing parent dir",
  },
  {
    id: "S16",
    file: "src/adapters/sqlite_sessions.ts",
    find: 'this.db.exec("PRAGMA foreign_keys = ON;");',
    replace: 'this.db.exec("PRAGMA foreign_keys = OFF;");',
    why: "UC10 foreign keys ON pragma",
  },
  {
    id: "S17",
    file: "src/adapters/sqlite_sessions.ts",
    find: 'this.db.exec("ROLLBACK");',
    replace: "void 0;",
    why: "UC10 rollback leaves no partial session",
  },
  {
    id: "S18",
    file: "src/server/app.ts",
    find: "    prompt.trim().length < 1",
    replace: "    prompt.length < 1",
    why: "UC7 whitespace-only prompt rejected",
  },
  {
    id: "S20",
    file: "src/server/app.ts",
    find: "  if (!deleted) {",
    replace: "  if (deleted) {",
    why: "UC10 delete success returns 204",
  },
  {
    id: "S21",
    file: "src/server/app.ts",
    find: "  const history = historyWindow(existing.turns, deps.config.maxTurns);",
    replace: "  const history = [];",
    why: "UC9 follow-up sends bounded history",
  },
  {
    id: "S22",
    file: "src/server/app.ts",
    find: "  const reply = isBlocked(result.classification) ? null : result.text;\n  const session = await deps.sessions.create({",
    replace:
      "  const reply = result.text;\n  const session = await deps.sessions.create({",
    why: "UC7 blocked create reply null",
  },
  {
    id: "S23",
    file: "src/adapters/bedrock_chat.ts",
    find: '    if (message.text === "") {',
    replace: '    if (message.text !== "") {',
    why: "UC9 empty history text rejected",
  },
  {
    id: "S24",
    file: "src/adapters/bedrock_chat.ts",
    find: "  const history = request.history ?? [];",
    replace: "  const history: typeof request.history = [];",
    why: "UC9 history pairs sent to Converse",
  },
  {
    id: "S25",
    file: "src/core/config.ts",
    find: '  if (sessionDbPath.includes("\\0")) {',
    replace: "  if (false) {",
    why: "UC7 SESSION_DB_PATH NUL rejected",
  },
  {
    id: "S26",
    file: "src/core/config.ts",
    find: '  webDistDir: "../frontend/dist",',
    replace: '  webDistDir: "dist",',
    why: "UC7 WEB_DIST_DIR default",
  },
  {
    id: "S28",
    file: "src/server/app.ts",
    find: '    if (relative === "index.html" || !fs.existsSync(root)) {',
    replace: '    if (relative === "index.html" || true) {',
    why: "static missing file 404 vs missing dist 502",
  },
  {
    id: "S29",
    file: "src/server/app.ts",
    find: "  if (!validateSessionId(id)) {\n    sendSessionNotFound(res, id);\n    return;\n  }\n  const session = await deps.sessions.get(id);",
    replace:
      "  if (false) {\n    sendSessionNotFound(res, id);\n    return;\n  }\n  const session = await deps.sessions.get(id);",
    why: "UC8 invalid id no store lookup",
  },
  {
    id: "S30",
    file: "src/adapters/sqlite_sessions.ts",
    find: '        .prepare("UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?")\n        .run(title, timestamp, id);\n      return Number(result.changes) > 0;',
    replace:
      '        .prepare("UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?")\n        .run(title, timestamp, id);\n      return Number(result.changes) >= 0;',
    why: "rename unknown session returns null",
  },
  {
    id: "S31",
    file: "src/core/session.ts",
    find: '  return title.replace(/\\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH);',
    replace:
      '  return title.replace(/\\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH + 1);',
    why: "titles are cut at exactly 60 characters",
  },
  {
    id: "S32",
    file: "src/server/app.ts",
    find: '    deleted: false,\n    note: "check mode: nothing was deleted.",',
    replace:
      '    deleted: true,\n    note: "check mode: nothing was deleted.",',
    why: "resource check reports deleted false",
  },
  {
    id: "S33",
    file: "src/server/app.ts",
    find: "  const title = normalizeSessionTitle(rawTitle);\n  if (title.length === 0) {",
    replace: "  const title = rawTitle;\n  if (title.length === 0) {",
    why: "rename normalizes the title before storing",
  },
  {
    id: "S19",
    file: "src/server/app.ts",
    find: "    message: `session not found: ${id}`,\n    exitCode: 2,",
    replace: "    message: `session not found: ${id}`,\n    exitCode: 3,",
    why: "UC8 NOT_FOUND exact body exitCode 2",
  },
];

const E2E_MUTANTS = [
  {
    id: "E01",
    file: "src/cli.ts",
    find: 'if (prompt === undefined || prompt === "") {',
    replace: 'if (prompt === undefined && prompt === "") {',
    why: "missing/empty prompt tests need the disjunction",
  },
  {
    id: "E02",
    file: "src/cli.ts",
    find: "console.error('chat requires --prompt \"<text>\"');",
    replace: "console.error('chat requires a prompt');",
    why: "missing-prompt tests pin the exact message",
  },
  {
    id: "E03",
    file: "src/cli.ts",
    find: "console.error(`unknown command: ${command}`);",
    replace: "console.error(`bad command: ${command}`);",
    why: "unknown-command test pins the exact message",
  },
  {
    id: "E04",
    file: "src/cli.ts",
    find: "`--turns: must be a positive integer, got ${JSON.stringify(turnsRaw)}`,",
    replace: "`--turns: bad value, got ${JSON.stringify(turnsRaw)}`,",
    why: "bad-turns tests pin the exact message",
  },
  {
    id: "E05",
    file: "src/cli.ts",
    find: "if (!Number.isInteger(turns) || turns < 1) {",
    replace: "if (!Number.isInteger(turns) || turns < 0) {",
    why: "zero-turns test needs the < 1 bound",
  },
  {
    id: "E06",
    file: "src/cli.ts",
    find: 'console.error("teardown requires --prove");',
    replace: 'console.error("teardown requires a flag");',
    why: "teardown-without-prove test pins the exact message",
  },
  {
    id: "E07",
    file: "src/cli.ts",
    find: 'if (!hasFlag(args, "prove")) {',
    replace: 'if (hasFlag(args, "prove")) {',
    why: "teardown-without-prove test needs the negation",
  },
  {
    id: "E08",
    file: "src/cli.ts",
    find: "Sends one guarded chat turn with explicit maxTokens and the pinned",
    replace: "Sends one guarded chat turn with explicit maxTokens and a",
    why: "chat-help test pins the help text",
  },
  {
    id: "E09",
    file: "src/server/app.ts",
    find: "if (maxTokensRaw > deps.config.maxTokens) {",
    replace: "if (maxTokensRaw < deps.config.maxTokens) {",
    why: "UC5 server e2e rejects maxTokens above the cap with 400",
  },
  {
    id: "E10",
    file: "src/core/caps.ts",
    find: "if (turns > config.maxTurns) {",
    replace: "if (turns < config.maxTurns) {",
    why: "UC5 server e2e rejects 4 turns naming MAX_TURNS",
  },
  {
    id: "E11",
    file: "src/server/app.ts",
    find: "sendJson(res, 405, {",
    replace: "sendJson(res, 404, {",
    why: "server e2e pins 405 for a wrong method on an API path",
  },
  {
    id: "E12",
    file: "src/server/app.ts",
    find: "        sendNotFound(res, pathname);\n      } catch",
    replace:
      '        sendJson(res, 400, { code: "BAD_INPUT", message: "mutated", exitCode: 2 });\n      } catch',
    why: "server e2e pins 404 for an unknown path",
  },
  {
    id: "E13",
    file: "src/server/transport.ts",
    find: 'if (!isLoopbackHost(host) && source[NON_LOOPBACK_CONFIRM_KEY] !== "1") {',
    replace:
      'if (!isLoopbackHost(host) || source[NON_LOOPBACK_CONFIRM_KEY] !== "1") {',
    why: "server e2e starts on loopback without ALLOW_NON_LOOPBACK",
  },
  {
    id: "E14",
    file: "src/server/transport.ts",
    find: "port < 1 || port > 65535",
    replace: "port < 1 || port > 65536",
    why: "server e2e exits 2 for PORT 65536",
  },
  {
    id: "E15",
    file: "src/server/index.ts",
    find: "credentialsPresent: hasAwsCredentials(process.env),",
    replace: "credentialsPresent: true,",
    why: "UC6 server e2e reports credentialsPresent false",
  },
  {
    id: "E16",
    file: "src/server/app.ts",
    find: '"AWS_PROFILE",',
    replace: '"AWS_PROFILE_UNSET",',
    why: "UC6 server e2e counts a named profile as credentials present",
  },
  {
    id: "E17",
    file: "src/server/app.ts",
    find: 'if (typeof prompt !== "string" || prompt.length < 1) {',
    replace: 'if (typeof prompt !== "string" || prompt.length < 0) {',
    why: "UC6 server e2e rejects an empty prompt with 400",
  },
  {
    id: "E18",
    file: "src/server/index.ts",
    find: "return error.exitCode;",
    replace: "return 1;",
    why: "server e2e exits 2 for a refused HOST",
  },
  {
    id: "E19",
    file: "src/server/app.ts",
    find: "sendJson(res, 502, {",
    replace: "sendJson(res, 500, {",
    why: "server e2e pins 502 for a missing static asset",
  },
  {
    id: "E20",
    file: "src/server/errors.ts",
    find: "status: 400,",
    replace: "status: 422,",
    why: "server e2e pins 400 for every bad-input rejection",
  },
  {
    id: "E21",
    file: "src/server/index.ts",
    find: "if (code !== 0) {",
    replace: "if (code === 0) {",
    why: "server e2e needs a live server after start and exit 2 on refusal",
  },
  {
    id: "E22",
    file: "src/server/app.ts",
    find: "    ? override\n",
    replace: '    ? path.join(home, ".aws", name)\n',
    why: "UC6 server e2e honors file overrides; HOME cannot bypass them",
  },
];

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
  return "unit,e2e";
}

const root = process.cwd();
const tiers = tierArg(process.argv.slice(2))
  .split(",")
  .map((part) => part.trim())
  .filter((part) => part.length > 0);
const tsxBin = join(root, "node_modules", ".bin", "tsx");
const unitFiles = collect(join(root, "tests", "unit"), []);
const componentFiles = collect(join(root, "tests", "component"), []);
const offlineE2E = [
  join(root, "tests", "e2e", "cli-offline.test.ts"),
  join(root, "tests", "e2e", "server-offline.test.ts"),
];

function runSuite(label, files, timeoutMs) {
  const run = spawnSync(tsxBin, ["--test", ...files], {
    stdio: "pipe",
    encoding: "utf8",
    timeout: timeoutMs,
  });
  return { status: run.status, timedOut: run.error !== undefined };
}

const onlyIndex = process.argv.indexOf("--only");
const only =
  onlyIndex >= 0 && process.argv[onlyIndex + 1] !== undefined
    ? new Set(process.argv[onlyIndex + 1].split(","))
    : null;
const plan = [];
if (tiers.includes("unit")) {
  for (const mutant of UNIT_MUTANTS) {
    plan.push({ ...mutant, tier: "unit" });
  }
}
if (tiers.includes("component")) {
  for (const mutant of COMPONENT_MUTANTS) {
    plan.push({ ...mutant, tier: "component" });
  }
}
if (tiers.includes("e2e")) {
  for (const mutant of E2E_MUTANTS) {
    plan.push({ ...mutant, tier: "e2e" });
  }
}
const selected = only === null ? plan : plan.filter((m) => only.has(m.id));
if (selected.length === 0) {
  console.log("mutation: no mutants selected for tiers=" + tiers.join(","));
  process.exit(1);
}

console.log("mutation: verifying green baseline before mutating");
const needsUnit = selected.some(
  (m) => m.tier === "unit" || m.tier === "component",
);
const baselineUnit = needsUnit
  ? runSuite("unit+component", [...unitFiles, ...componentFiles], 300000)
  : { status: 0, timedOut: false };
const baselineE2E = selected.some((m) => m.tier === "e2e")
  ? runSuite("e2e-offline", offlineE2E, 600000)
  : { status: 0, timedOut: false };
if (baselineUnit.status !== 0 || baselineE2E.status !== 0) {
  console.log(
    `mutation: baseline red (unit=${baselineUnit.status} e2e=${baselineE2E.status}); refusing to mutate`,
  );
  process.exit(1);
}

let killed = 0;
let timeouts = 0;
const survivors = [];
for (const mutant of selected) {
  const path = join(root, mutant.file);
  const original = readFileSync(path, "utf8");
  const occurrences = original.split(mutant.find).length - 1;
  if (occurrences !== 1) {
    console.log(
      `mutation: SKIP ${mutant.id} (${mutant.file}): ${occurrences} matches, need exactly 1`,
    );
    survivors.push(`${mutant.id} (no unique match)`);
    continue;
  }
  writeFileSync(path, original.replace(mutant.find, mutant.replace));
  let verdict;
  try {
    const result =
      mutant.tier === "e2e"
        ? runSuite("e2e-offline", offlineE2E, 600000)
        : runSuite("unit+component", [...unitFiles, ...componentFiles], 300000);
    if (result.timedOut) {
      verdict = "timeout (counts as killed)";
      timeouts += 1;
    } else if (result.status !== 0) {
      verdict = "killed";
      killed += 1;
    } else {
      verdict = "SURVIVED";
      survivors.push(mutant.id);
    }
  } finally {
    writeFileSync(path, original);
  }
  const restored = readFileSync(path, "utf8") === original;
  console.log(
    `mutation: ${mutant.id} [${mutant.tier}] ${verdict} (${mutant.why}) restored=${restored}`,
  );
  if (!restored) {
    console.log(`mutation: FATAL ${mutant.id} did not restore ${mutant.file}`);
    process.exit(1);
  }
}

const total = selected.length;
const score = total === 0 ? 0 : ((killed + timeouts) / total) * 100;
console.log(
  `mutation: tier=${tiers.join(",")} total=${total} killed=${killed} timeouts=${timeouts} survived=${survivors.length} score=${score}`,
);
if (survivors.length > 0) {
  console.log(`mutation: SURVIVORS ${survivors.join(",")}`);
  process.exit(1);
}
console.log("mutation: PASS no survivors");
