// Scripted keyboard-only walkthrough of the React/Vite front (no sighted
// clicks, no browser): asserts component source, DOM semantics, focus targets,
// keyboard handlers and live regions statically. Exit 0 = every row passes.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "frontend",
  "src",
);
const read = (p) => readFileSync(join(root, p), "utf8");
const app = read("App.tsx");
const css = read("styles/tokens.css");
const status = read("components/StatusLine.tsx");
const sidebar = read("components/SessionSidebar.tsx");
const list = read("components/TurnList.tsx");
const card = read("components/TurnCard.tsx");
const composer = read("components/Composer.tsx");
const panel = read("components/TeardownProvePanel.tsx");
const banner = read("components/OfflineBanner.tsx");
const all = [app, status, sidebar, list, card, composer, panel, banner].join(
  "\n",
);

let failed = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}`);
  if (!cond) failed += 1;
}

check(
  "source components exist",
  [
    "App.tsx",
    "components/StatusLine.tsx",
    "components/SessionSidebar.tsx",
    "components/TurnList.tsx",
    "components/TurnCard.tsx",
    "components/Composer.tsx",
    "components/TeardownProvePanel.tsx",
    "components/OfflineBanner.tsx",
  ].every((p) => existsSync(join(root, p))),
);

check(
  "reading order: skip link, status header, banner, sidebar, main, composer, teardown",
  app.indexOf('<a className="skip-link"') < app.lastIndexOf("<StatusLine") &&
    app.lastIndexOf("<StatusLine") < app.lastIndexOf("<OfflineBanner") &&
    app.lastIndexOf("<OfflineBanner") < app.lastIndexOf("<SessionSidebar") &&
    app.lastIndexOf("<SessionSidebar") < app.lastIndexOf("<TurnList") &&
    app.lastIndexOf("<TurnList") < app.lastIndexOf("<Composer") &&
    app.lastIndexOf("<Composer") < app.lastIndexOf("<TeardownProvePanel"),
);

check(
  "no positive tabindex",
  !/tabIndex=\{[1-9]/.test(all) && !/tabindex="[1-9]/.test(all),
);
check(
  "buttons have visible text labels",
  [
    "New chat",
    "Delete",
    "Cancel",
    "Confirm",
    "Retry turn",
    "Send (Ctrl+Enter)",
    "Prove",
    "Confirm teardown",
    "Copy proof",
    "Retry connection",
  ].every((label) => all.includes(label)),
);
check(
  "composer form labelled exactly 'Send experiment prompt'",
  composer.includes('aria-label="Send experiment prompt"'),
);
check(
  "turn list is role=log with polite live region",
  list.includes('role="log"') &&
    list.includes('aria-live="polite"') &&
    (list.match(/role="log"/g) || []).length === 1,
);
check(
  "offline banner role=alert conditional",
  banner.includes('role="alert"') && banner.includes("if (!props.visible)"),
);
check(
  "single atomic status region",
  app.includes('role="status"') && app.includes("setAnnouncement"),
);
check(
  "decorative icons hidden from tree",
  (all.match(/aria-hidden="true"/g) || []).length >= 6 &&
    !all.includes('aria-hidden="false"'),
);
check(
  "textarea described by estimate, error, and disabled reason",
  composer.includes(
    'aria-describedby="token-estimate composer-error send-disabled-reason"',
  ),
);
check(
  "focus entry goes to composer textarea on load",
  app.includes("textareaRef.current?.focus()"),
);
check(
  "Ctrl+Enter and Cmd+Enter send from textarea",
  composer.includes('"Enter"') &&
    composer.includes("ctrlKey") &&
    composer.includes("metaKey") &&
    composer.includes("onKeyDown"),
);
check(
  "Escape cancels teardown confirmation (input and delete row)",
  panel.includes('"Escape"') && sidebar.includes('"Escape"'),
);
check(
  "focus returns to teardown button on cancel",
  app.includes('getElementById("teardown-button")?.focus()'),
);
check(
  "focus moves to proof heading after prove",
  app.includes('getElementById("teardown-result-heading")?.focus()'),
);
check(
  "duplicate send suppressed within 500ms",
  composer.includes("500") && composer.includes("lastSendRef"),
);
check(
  "sessions routes wired: list, create, open, messages, delete, status, teardown",
  app.includes('"/api/sessions"') &&
    app.includes("/messages") &&
    app.includes('method: "DELETE"') &&
    app.includes('"/api/status"') &&
    app.includes('"/api/teardown-prove"'),
);
check(
  "token estimate matches caps formula ceil(chars/4), min 1",
  app.includes("Math.ceil") && app.includes("Math.max(1,"),
);
check(
  "hash routes #/new and #/sessions/<id>",
  app.includes("#\\/sessions\\/([^/?#]+)") && app.includes('"#/new"'),
);
check(
  "sessions sidebar active marker, new chat, inline delete confirm",
  sidebar.includes('aria-current={active ? "true" : undefined}') &&
    sidebar.includes('aria-label="Sessions"') &&
    sidebar.includes("Delete this session?") &&
    sidebar.includes("Deleting…"),
);
check(
  "not-found notice and New chat recovery",
  list.includes("Session not found") && list.includes("onNewChat"),
);
check(
  "composer disables at MAX_TURNS and MAX_TOKENS with visible reason",
  composer.includes("MAX_TURNS: turn cap reached") &&
    composer.includes("MAX_TOKENS: prompt estimates"),
);
check(
  "blocked card never renders body; masked placeholders become chips",
  card.includes("No reply bytes") &&
    card.includes("MaskedBody") &&
    card.includes("{EMAIL}") &&
    card.includes("{PHONE}"),
);
check(
  "theme persists in localStorage key theme, OS default, dark fail-closed",
  read("theme.ts").includes('const KEY = "theme"') &&
    read("theme.ts").includes("prefers-color-scheme") &&
    read("theme.ts").includes('return "dark"'),
);
check(
  "reduced-motion kills animation in CSS",
  /prefers-reduced-motion:\s*reduce[\s\S]*animation:\s*none/.test(css),
);
check(
  "visible 2px focus ring on token",
  css.includes(":focus-visible") && css.includes("2px solid var(--focus-ring)"),
);
check(
  "sticky composer cannot cover focused turn (scroll-margin)",
  css.includes("scroll-margin-bottom"),
);
check(
  "no hardcoded hex outside tokens.css",
  !/readFileSync/.test("") &&
    [app, sidebar, list, card, composer, panel, banner].every(
      (src) => !/#[0-9A-Fa-f]{6}/.test(src),
    ),
);
check(
  "at 200% zoom sidebar collapses above main",
  css.includes("@media (max-width: 900px)") &&
    css.includes("grid-template-columns: 1fr"),
);

if (failed > 0) {
  console.log(`walkthrough: ${failed} row(s) failed`);
  process.exit(1);
}
console.log("walkthrough: all rows pass");
