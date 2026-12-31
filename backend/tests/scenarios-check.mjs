// Granularity check: `npm run scenarios:check`.
// Verifies every S1-S10 scenario from the program-1 scenarios document and
// every web UI use case UC1-UC6
// maps to existing test files that name it, then lists the full mapping.
// A S1-S10 entry is a file that must contain the scenario token; a UC entry
// is [tier, file, title, kind] where the file must contain that exact test
// title (component tests name the behavior, not the UC token). Every tier
// that covers a UC must list at least one "negative" entry; a tier without
// one is printed as a NEGATIVE GAP. Exits 0 only when all 16 scenarios and
// use cases map with zero missing entries and zero negative gaps.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const T = (path) => join(root, path);

// Scenario -> covering test files (each file must exist and name the token).
const MAP = {
  S1: [
    "tests/component/guarded-chat.test.ts",
    "tests/live/converse-matrix.test.ts",
    "tests/e2e/composition.test.ts",
  ],
  S2: [
    "tests/component/guarded-chat.test.ts",
    "tests/live/converse-matrix.test.ts",
    "tests/e2e/composition.test.ts",
  ],
  S3: [
    "tests/component/guarded-chat.test.ts",
    "tests/live/converse-matrix.test.ts",
  ],
  S4: [
    "tests/component/guarded-chat.test.ts",
    "tests/live/converse-matrix.test.ts",
    "tests/e2e/composition.test.ts",
  ],
  S5: [
    "tests/component/configurable-runtime.test.ts",
    "tests/unit/env-config.test.ts",
    "tests/e2e/cli-offline.test.ts",
  ],
  S6: [
    "tests/component/configurable-runtime.test.ts",
    "tests/unit/config.test.ts",
    "tests/unit/env-config.test.ts",
    "tests/live/converse-matrix.test.ts",
    "tests/e2e/composition.test.ts",
    "tests/e2e/cli-offline.test.ts",
  ],
  S7: [
    "tests/component/configurable-runtime.test.ts",
    "tests/unit/config.test.ts",
    "tests/e2e/cli-offline.test.ts",
  ],
  S8: ["tests/component/zero-residue.test.ts", "tests/e2e/composition.test.ts"],
  S9: [
    "tests/component/zero-residue.test.ts",
    "tests/live/guardrail-tag-filter.test.ts",
    "tests/e2e/composition.test.ts",
  ],
  S10: [
    "tests/component/zero-residue.test.ts",
    "tests/live/budget-alert.test.ts",
  ],
};

// Use case -> [tier, file, exact test title, kind] entries.
const U = "tests/unit/server-app-handler.test.ts";
const C = "tests/component/server-routes.test.ts";
const CW = "tests/component/web-ui-offline-conformance.test.ts";
const L = "tests/live/server-chat-live.test.ts";
const LS = "tests/live/server-status-teardown-live.test.ts";
const LC = "tests/live/server-caps-live.test.ts";
const EO = "tests/e2e/server-offline.test.ts";
const EC = "tests/e2e/server-composition.test.ts";
const LN = "tests/live/server-negatives-live.test.ts";
const CN = "tests/component/server-config-negatives.test.ts";
const WEB = {
  UC1: [
    [
      "live",
      LN,
      "UC1 negative live via server: unknown model id fails 502 DEPENDENCY_ERROR exit 3",
      "negative",
    ],
    [
      "unit",
      U,
      "UC1 unit: safe turn is 200 with exact ChatResult keys and defaults",
      "positive",
    ],
    ["unit", U, "UC1 unit: dependency failures map to 502 exit 3", "negative"],
    [
      "component",
      CW,
      "valid turn within caps: 200 with exact ChatResult keys",
      "positive",
    ],
    [
      "component",
      CW,
      "AWS denial via fake: 502 exit 3 naming ARN/action, no secrets",
      "negative",
    ],
    [
      "live",
      L,
      "UC1 live via server: benign turn returns safe text (end_turn)",
      "positive",
    ],
    [
      "e2e",
      EC,
      "UC1 e2e: benign turn returns 200 safe with end_turn",
      "positive",
    ],
    [
      "e2e",
      EO,
      "UC1 negative e2e: valid turn without credentials fails 502 exit 3, no secrets",
      "negative",
    ],
    [
      "e2e",
      EO,
      "UC1 negative e2e: a stopped backend is unreachable",
      "negative",
    ],
  ],
  UC2: [
    [
      "unit",
      U,
      "UC2 unit: blocked turn is 403 exit 4 naming guardrail id and version",
      "negative",
    ],
    [
      "component",
      CW,
      "blocked turn: 403 exit 4 naming guardrail id and version",
      "negative",
    ],
    [
      "live",
      L,
      "UC2 live via server: denied-topic turn blocked with exit-4 parity (403)",
      "negative",
    ],
    [
      "e2e",
      EC,
      "UC2 e2e: denied-topic turn is 403 GUARDRAIL_BLOCKED exit 4",
      "negative",
    ],
  ],
  UC3: [
    [
      "live",
      LN,
      "UC3 negative live: invalid GUARDRAIL_PII_ACTION is rejected at config load with exit 2 / 400, zero Converse calls",
      "negative",
    ],
    [
      "component",
      CN,
      "UC3 negative component: invalid GUARDRAIL_PII_ACTION is rejected 400 before the fake ChatPort is called",
      "negative",
    ],
    [
      "unit",
      U,
      "UC3 unit: masked turn stays 200 with classification masked",
      "positive",
    ],
    [
      "unit",
      U,
      "UC3 negative unit: intervened text with raw PII and no placeholder is never shown",
      "negative",
    ],
    [
      "e2e",
      EC,
      "UC3 negative e2e: the masked reply carries no raw email or phone number",
      "negative",
    ],
    ["component", C, "masked turn still 200 (blocked arm false)", "positive"],
    [
      "live",
      L,
      "UC3 live via server: PII-eliciting turn masked with placeholders",
      "positive",
    ],
    [
      "e2e",
      EC,
      "UC3 e2e: PII-eliciting turn is 200 masked with placeholders",
      "positive",
    ],
  ],
  UC4: [
    [
      "live",
      LN,
      "UC4 negative live via server: teardown-prove with an unmatched tag lists 0 and deleted false",
      "negative",
    ],
    [
      "unit",
      U,
      "UC4 unit: teardown-prove is check mode, deleted false, id+arn only",
      "positive",
    ],
    [
      "unit",
      U,
      "UC4 unit: teardown-prove failure maps to 502 exit 3",
      "negative",
    ],
    [
      "component",
      CW,
      "POST /api/teardown-prove: 200 checkMode, deleted false, inventory kept",
      "positive",
    ],
    ["component", C, "teardown-prove probe failure: 502 exit 3", "negative"],
    [
      "live",
      LS,
      "UC4 live via server: teardown-prove is check-mode, deleted:false",
      "positive",
    ],
    ["e2e", EC, "UC4 e2e: teardown-prove deletes tagged resources", "positive"],
    [
      "e2e",
      EO,
      "UC4 negative e2e: teardown-prove without credentials fails 502 exit 3",
      "negative",
    ],
  ],
  UC5: [
    [
      "unit",
      U,
      "UC5 unit: maxTokens exactly at the server cap and explicit turns pass",
      "positive",
    ],
    [
      "unit",
      U,
      "UC5 unit: over-cap requests are 400 naming the cap key, zero calls",
      "negative",
    ],
    [
      "component",
      CW,
      "prompt over MAX_TOKENS: 400 exit 2 naming MAX_TOKENS, zero calls",
      "negative",
    ],
    [
      "component",
      CW,
      "turns over MAX_TURNS: 400 exit 2 naming MAX_TURNS, zero calls",
      "negative",
    ],
    [
      "live",
      LC,
      "UC5 live via server: over-token prompt rejected, names MAX_TOKENS",
      "negative",
    ],
    [
      "live",
      LC,
      "UC5 live via server: 4-turn request rejected, names MAX_TURNS",
      "negative",
    ],
    [
      "e2e",
      EO,
      "UC5 e2e: over-token prompt is rejected 400 naming MAX_TOKENS before spend",
      "negative",
    ],
    [
      "e2e",
      EO,
      "UC5 e2e: 4 turns over MAX_TURNS=3 is rejected 400 naming MAX_TURNS",
      "negative",
    ],
  ],
  UC6: [
    [
      "live",
      LN,
      "UC6 negative live via server: status with an unknown guardrail id is 200 with guardrailLive false",
      "negative",
    ],
    [
      "unit",
      U,
      "UC6 unit: status reports booleans, ids and region only",
      "positive",
    ],
    [
      "unit",
      U,
      "UC6 unit: status without credentials reports credentialsPresent false",
      "negative",
    ],
    [
      "component",
      C,
      "status healthy: 200 exact keys, booleans only, no secrets",
      "positive",
    ],
    [
      "component",
      C,
      "status without credentials: 200 with credentialsPresent false",
      "negative",
    ],
    [
      "component",
      CW,
      "malformed JSON body: 400 documented error, zero calls",
      "negative",
    ],
    [
      "live",
      LS,
      "status live via server: credentials present, guardrail live",
      "positive",
    ],
    [
      "e2e",
      EC,
      "UC6 e2e: live status shows credentials present and guardrail live",
      "positive",
    ],
    [
      "e2e",
      EO,
      "UC6 e2e: no credentials, status reports credentialsPresent false",
      "negative",
    ],
    [
      "e2e",
      EO,
      "UC6 e2e: malformed JSON body is rejected 400 naming prompt",
      "negative",
    ],
  ],
  UC7: [
    [
      "unit",
      "tests/unit/session-core.test.ts",
      "titleFromPrompt: tabs and newlines collapse into one space",
      "positive",
    ],
    [
      "unit",
      "tests/unit/session-core.test.ts",
      "historyWindow: a blocked turn without reply is skipped",
      "negative",
    ],
    [
      "unit",
      "tests/unit/session-core.test.ts",
      "isBlocked: blocked is true, safe and masked are false",
      "negative",
    ],
    [
      "unit",
      "tests/unit/session-config.test.ts",
      "SESSION_DB_PATH: a NUL byte is rejected with badInput naming the key",
      "negative",
    ],
    [
      "unit",
      "tests/unit/session-routes-unit.test.ts",
      "create session: 201 with title from prompt and blocked reply null",
      "positive",
    ],
    [
      "unit",
      "tests/unit/session-routes-unit.test.ts",
      "create session: masked keeps reply text and 400 prompt cases",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc7_1 create valid: 201 session with normalized title, one converse call without history",
      "positive",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc7_n4 blocked outcome: 201 with reply null and blocked classification, not 403",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc7_n1 empty, whitespace, missing, non-string, extra key, malformed body: 400 key prompt, zero calls",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc7_n2 prompt over MAX_TOKENS: 400 key MAX_TOKENS, zero calls",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc7_n3 dependency failure: CliError 3 and generic Error map to 502, zero store calls",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc7_n2 store failure after converse: create rejection maps to 502",
      "negative",
    ],
    [
      "live",
      "tests/live/session-guardrail-outcomes-live.test.ts",
      "UC7 negative live: blocked outcome stored with reply null",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC7 e2e: create session returns 201 with normalized title and turn seq 1",
      "positive",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC7 negative e2e: blocked outcome stored blocked with reply null",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC7 negative e2e: empty prompt rejected 400 naming prompt, zero rows",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC7 negative e2e: over MAX_TOKENS rejected 400, zero rows",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC7 negative e2e: dependency failure without credentials is 502 exit 3, zero rows",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-browser-contract.test.ts",
      "UC7 e2e: browser contract serves app shell and creates a session",
      "positive",
    ],
  ],
  UC8: [
    [
      "unit",
      "tests/unit/session-core.test.ts",
      "validateSessionId: lowercase UUID v4 is accepted",
      "positive",
    ],
    [
      "unit",
      "tests/unit/session-core.test.ts",
      "validateSessionId: uppercase hex is rejected",
      "negative",
    ],
    [
      "unit",
      "tests/unit/session-routes-unit.test.ts",
      "list sessions: 200 sessions verbatim",
      "positive",
    ],
    [
      "unit",
      "tests/unit/session-routes-unit.test.ts",
      "get session: invalid id, null record, and hit",
      "negative",
    ],
    [
      "unit",
      "tests/unit/sqlite-sessions-unit.test.ts",
      "list orders by updatedAt DESC then id ASC and counts turns",
      "positive",
    ],
    [
      "unit",
      "tests/unit/sqlite-sessions-unit.test.ts",
      "get returns null for unknown and full record for known",
      "negative",
    ],
    [
      "component",
      "tests/component/sqlite-sessions.test.ts",
      "list: orders by updatedAt DESC then id ASC and returns exact summary keys",
      "positive",
    ],
    [
      "component",
      "tests/component/sqlite-sessions.test.ts",
      "get: known id returns full record with turns in seq order; unknown returns null",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc8_1 list ordered: 200 sessions array verbatim, zero chat calls",
      "positive",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc8_2 get known id: 200 session with ascending turns",
      "positive",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc8_n2 empty store: 200 sessions []",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc8_n1 unknown or invalid id: 404 NOT_FOUND exact body, zero store lookup for invalid",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC8 e2e: list and open session over HTTP",
      "positive",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC8 negative e2e: empty store returns 200 sessions empty",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC8 negative e2e: unknown id is 404 NOT_FOUND with message session not found",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-browser-contract.test.ts",
      "UC8 e2e: browser contract hash route resolves stored session by id",
      "positive",
    ],
    [
      "e2e",
      "tests/e2e/session-browser-contract.test.ts",
      "UC8 negative e2e: browser contract unknown session returns 404 NOT_FOUND",
      "negative",
    ],
  ],
  UC9: [
    [
      "unit",
      "tests/unit/session-core.test.ts",
      "historyWindow: five turns with maxTurns 3 keeps the last three pairs in order",
      "positive",
    ],
    [
      "unit",
      "tests/unit/session-core.test.ts",
      "nextTurnNumber: three turns give 4",
      "positive",
    ],
    [
      "unit",
      "tests/unit/session-core.test.ts",
      "historyWindow: maxTurns 0 gives no messages",
      "negative",
    ],
    [
      "unit",
      "tests/unit/bedrock-history.test.ts",
      "history two pairs: messages ordered user/assistant then final user prompt",
      "positive",
    ],
    [
      "unit",
      "tests/unit/bedrock-history.test.ts",
      "history with an empty text is rejected with badInput naming history",
      "negative",
    ],
    [
      "unit",
      "tests/unit/session-routes-unit.test.ts",
      "append: invalid id, null record, masked history, append null",
      "negative",
    ],
    [
      "unit",
      "tests/unit/session-routes-unit.test.ts",
      "append: blocked converse result stores reply null",
      "positive",
    ],
    [
      "unit",
      "tests/unit/session-routes-unit.test.ts",
      "append: caps rejected at MAX_TURNS and MAX_TOKENS",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc9_1 follow-up under cap: history window from prior turns, appendTurn once, 201",
      "positive",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc9_2 masked result: stored verbatim with classification masked, reply in body",
      "positive",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc9_1 blocked follow-up: stored with reply null",
      "positive",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc9_n1 session at MAX_TURNS: 400 key MAX_TURNS exact message, zero append/chat",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc9_n2 unknown id: 404 NOT_FOUND, zero append/chat",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc9_n3 over MAX_TOKENS on follow-up: 400 key MAX_TOKENS, zero append/chat",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc9_n4 converse failure on follow-up: 502, appendTurn not called",
      "negative",
    ],
    [
      "live",
      "tests/live/session-converse-history-live.test.ts",
      "UC9 live: follow-up sends bounded history to real Converse",
      "positive",
    ],
    [
      "live",
      "tests/live/session-converse-history-live.test.ts",
      "UC9 negative live: dependency denial is 502 exit 3, no turn appended",
      "negative",
    ],
    [
      "live",
      "tests/live/session-guardrail-outcomes-live.test.ts",
      "UC9 positive live: masked reply stored and resent as history",
      "positive",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC9 e2e: follow-up appends turn with bounded history and updates updatedAt",
      "positive",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC9 positive e2e: masked reply round trip stores placeholders and resends as history",
      "positive",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC9 negative e2e: unknown id rejected 404 NOT_FOUND, zero calls",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC9 negative e2e: session at MAX_TURNS rejected 400 naming MAX_TURNS, zero calls",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC9 negative e2e: unknown id rejected 404 NOT_FOUND, zero rows",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC9 negative e2e: over MAX_TOKENS rejected 400 naming MAX_TOKENS, zero rows",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC9 negative e2e: dependency failure is 502 exit 3, session unchanged",
      "negative",
    ],
  ],
  UC10: [
    [
      "unit",
      "tests/unit/sqlite-sessions-unit.test.ts",
      "delete returns false for unknown and true once, cascading turns",
      "positive",
    ],
    [
      "unit",
      "tests/unit/sqlite-sessions-unit.test.ts",
      "transaction rolls back and rethrows on a constraint failure",
      "negative",
    ],
    [
      "unit",
      "tests/unit/session-routes-unit.test.ts",
      "delete: invalid id, not deleted, deleted",
      "negative",
    ],
    [
      "component",
      "tests/component/sqlite-sessions.test.ts",
      "delete: removes session and its turns by cascade, second delete returns false",
      "positive",
    ],
    [
      "component",
      "tests/component/sqlite-sessions.test.ts",
      "privacy: blocked reply is NULL and masked placeholders contain no raw PII bytes in the DB file",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc10_1 delete known: 204 empty body, delete called once",
      "positive",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc10_n1 delete unknown: 404 NOT_FOUND exact body",
      "negative",
    ],
    [
      "component",
      "tests/component/session-routes.test.ts",
      "uc10 delete dependency failure: 502 exit 3",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC10 e2e: delete returns 204 and removes session and turns",
      "positive",
    ],
    [
      "e2e",
      "tests/e2e/session-composition.test.ts",
      "UC10 negative e2e: blocked reply null and masked placeholders only in DB",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-offline.test.ts",
      "UC10 negative e2e: delete unknown id is 404 NOT_FOUND, store unchanged",
      "negative",
    ],
    [
      "e2e",
      "tests/e2e/session-browser-contract.test.ts",
      "UC10 e2e: browser contract delete returns 204 and session is gone",
      "positive",
    ],
  ],
};

let missing = 0;
let negativeGaps = 0;
for (const scenario of Object.keys(MAP).sort()) {
  const confirmed = [];
  for (const file of MAP[scenario]) {
    const full = T(file);
    const token = new RegExp(`\\b${scenario}\\b`);
    if (!existsSync(full)) {
      console.log(`scenarios:check: ${scenario} MISSING FILE ${file}`);
      missing += 1;
      continue;
    }
    if (!token.test(readFileSync(full, "utf8"))) {
      console.log(`scenarios:check: ${scenario} UNNAMED IN ${file}`);
      missing += 1;
      continue;
    }
    confirmed.push(file);
  }
  console.log(
    `scenarios:check: ${scenario} covered by ${confirmed.join(", ")}`,
  );
}
for (const useCase of Object.keys(WEB).sort()) {
  const tiers = new Map();
  for (const [tier, file, title, kind] of WEB[useCase]) {
    const full = T(file);
    if (!existsSync(full)) {
      console.log(`scenarios:check: ${useCase} MISSING FILE ${file}`);
      missing += 1;
      continue;
    }
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (
      !new RegExp(`test(?:\\.skip)?\\(\\s*"${escaped}"`).test(
        readFileSync(full, "utf8"),
      )
    ) {
      console.log(
        `scenarios:check: ${useCase} MISSING TEST "${title}" IN ${file}`,
      );
      missing += 1;
      continue;
    }
    tiers.set(tier, [...(tiers.get(tier) ?? []), kind]);
  }
  for (const [tier, kinds] of tiers) {
    if (!kinds.includes("negative")) {
      console.log(`scenarios:check: ${useCase} NEGATIVE GAP IN TIER ${tier}`);
      negativeGaps += 1;
    }
  }
  const summary = [...tiers]
    .map(([tier, kinds]) => `${tier}(${kinds.join("+")})`)
    .join(", ");
  console.log(`scenarios:check: ${useCase} covered by ${summary}`);
}
const programOne = Object.keys(MAP).length;
const webUi = Object.keys(WEB).length;
const total = programOne + webUi;
console.log(
  `scenarios:check: scenarios=${programOne} useCases=${webUi} total=${total} missing=${missing} negativeGaps=${negativeGaps}`,
);
if (missing > 0 || negativeGaps > 0 || programOne !== 10 || webUi !== 10) {
  process.exit(1);
}
console.log(
  "scenarios:check: PASS every S1-S10 scenario and UC1-UC10 use case lists its tests, with a negative in every covering tier",
);
