# Snapshot Studio 0.4

Repeatable authenticated screenshots of web applications. Local only, TypeScript + Playwright, JSON workflows/manifests, no database or AI API. This release includes the engine, terminal CLI, browser-assisted recorder, reusable sessions and local Claude Code plugin; there is no graphical management interface.

## Setup (Mac, Linux, Windows)

Node.js 22.18+ (24 recommended).

```sh
npm install
npx playwright install chromium
npm run snapshot -- init
```

Edit applications.json, set your actual app's baseUrl and startPath, and use a read-only staging/demo account. Multiple applications are supported in the applications array. The default login uses an interactive saved session: run npm run snapshot -- login lure, sign in locally in the visible browser (including SSO/MFA), then press Enter. Set readySelector to an authenticated-only element. See the reusable-session section below.

## Record a workflow
```sh
npm run snapshot -- record lure campaign-management
```
Navigate in Chromium. While recording, a toolbar at the top centre has **Capture** and **Done** buttons, and **Ctrl+Shift+S** also captures (use it when a dialog is open). Captures are named from the dialog or page heading and selected tab. The toolbar never appears in screenshots, which are taken during replay. The terminal commands still work. The terminal logs clicks. When you reach a screen, enter `capture campaign-overview` in the terminal. Continue navigating and mark further captures, including tabs and dialogs. `wait 1500` adds a delay to the replay; `done` saves the JSON, `discard` saves nothing. The recorder marks screenshots; the **run** creates them. To overwrite an existing definition explicitly use --replace.

The recorder captures clicks (prefer data-testid attributes, IDs and links) but not typed values, keyboard navigation, address bar actions, drag-and-drop, cross-origin or iframe UI. Table rows are recorded by name (`containsText`: one line or cell of the row must read exactly this), so reordering and changing counts or dates do not break replay. Review the JSON: remove expectedText and use a selector/index for dynamic representative client or campaign selection; add explicit goto/wait steps where necessary. Some custom widgets may need manually authored selectors. The recorder's labels can include internal record names; review before sharing.

## Replay
```sh
npm run snapshot -- validate campaign-management
npm run snapshot -- run campaign-management
npm run snapshot -- run campaign-management --only campaign-overview
npm run snapshot -- run-all lure
npm run snapshot -- list
```
Screenshots, manifest.json and a searchable index.html gallery appear in captures/<app-id>/<workflow-id>/<timestamp>/. Use the printed path to open the gallery locally. Every run creates a new folder. A failed navigation stops subsequent captures to avoid taking screenshots of the wrong screen; a failed capture does not stop later steps. Partial/failed runs use a nonzero exit code and have a manifest.

Workflows can set viewport width/height/deviceScaleFactor. Use 1920×1080 with scale factor 2 for a 3840×2160 viewport capture (fullPage may be taller). Screenshot names automatically include an ordinal. To capture only the viewport rather than entire scrollable page specify fullPage:false. Use application maskSelectors or per-capture masks for sensitive UI regions.

## Automatic authentication (optional)

Set the app login object in applications.json:
```json
{
  "mode": "credentials",
  "url": "/login",
  "usernameEnv": "LURE_USERNAME",
  "passwordEnv": "LURE_PASSWORD",
  "usernameSelector": "input[type=email]",
  "passwordSelector": "input[type=password]",
  "submitSelector": "button[type=submit]",
  "readySelector": "nav"
}
```
Create a .env file in the folder you pass as --root (default: the current folder), set LURE_USERNAME and LURE_PASSWORD (the names given in usernameEnv and passwordEnv) there, and never commit it. Then you can add --headless to run commands. For MFA or SSO prefer session mode with interactive login. Legacy manual and credentials modes do not persist browser sessions; run-all may require login for each workflow. For public pages use mode none.

## Optional discovery

Add a step such as:
```json
{"action":"discover","name":"campaign-sections","selector":"nav a[href], main a[href]","maxDepth":2,"maxPages":15,"sampleRecords":true}
```
This explores actual visible internal links in a separate tab, starting from the current screen, and captures each reachable URL. Numeric, UUID and 24-character hex record IDs are sampled per route structure by default. Set sampleRecords:false to follow distinct records. Customize selector to keep discovery inside the desired area. Use explicit recorded click/capture steps for same-URL tabs and custom components. This does not guarantee exhaustive coverage. examples/campaign-management.json demonstrates the expected structure using placeholder selectors.

## Claude Code skill
From the Snapshot Studio project root:
```sh
mkdir -p .claude/skills
cp -R skills/snapshot .claude/skills/snapshot
```
Open Claude Code in the project, then explicitly invoke /snapshot list, /snapshot run WORKFLOW or /snapshot record APP WORKFLOW. The skill calls the same CLI; no MCP or API key is required. For manual login and recording, Claude should give the user the interactive command rather than attempting to handle their credentials. Alternatively, load the bundled local plugin described below.

## Safety and limitations
Use a read-only account on staging/demo data. After login browser routes block mutation HTTP methods and new WebSockets, constrain navigation to the application scope, and exclude destructive labels/URLs and forms. This is **best effort, not a security boundary**: GET endpoints, pre-existing connections, navigation redirects, and local UI interactions may still change state. The recorder blocks common destructive clicks, but normal manual actions can affect the application. Never use production admin credentials. A read-only POST allowlist is supported only for audited same-origin exact paths (not mixed GraphQL endpoints). Dynamic builder screens relying on blocked endpoints may not fully render.

The capture engine does not guarantee every screen or every custom control is reachable. It is intended for explicit repeatable workflows. Images/manifests may include private content; credentials and captures are ignored by Git. No external AI service is called, but the browser still makes the app's normal network requests.

## Tests
`npm test` checks workflow validation, route sampling, safety filters and gallery output without Chromium. `npm run test:browser` launches a local fixture with nested routes and verifies replay and screenshots. Set SNAPSHOT_CHROMIUM to a local Chromium binary when necessary. This package uses native Node TypeScript stripping; no build step is necessary.

## Commit messages
Commits and pull request titles use Conventional Commits (`feat: …`, `fix: …`). `npm install` turns on a local hook that checks commit messages, and CI checks pull request titles.

## Quality gates
Run `npm test` for the fast local unit/CLI suite, `npm run typecheck` for strict TypeScript checks, `npm run test:browser` for the authenticated browser suite, and `npm run test:all` for both. `npm run test:coverage` reports core line, function and branch coverage; enforces an 85% minimum overall core line coverage (90% remains our stretch target).

Browser integration tests use a local fixture server with synthetic credentials and data. They exercise multi-level client/campaign navigation, selected record clicks, same-URL tabs, asynchronous loading, dialogs, PNG dimensions, scoped discovery, failed navigation, expired login, safe replay, and recorder selectors. No Lure access or real secrets are needed. Failed test outputs are kept under the printed temporary path (or SNAPSHOT_TEST_OUTPUT). The CI workflow runs on pull requests and main pushes, uploads failed fixture screenshots/manifests and reports coverage. Protect main with the required CI checks before publishing a release.

The recorder lifecycle tests drive the same interactive command loop using a headless programmatic driver. They record and replay a real fixture workflow, reject duplicate capture names and malformed commands, verify explicit replacement and discard behavior, and confirm that invalid completion or interrupted input closes the browser without saving. Node coverage measures the host-side recorder; browser-injected JavaScript is behavior-tested separately and not fully measured by Node coverage.

## Interactive login and reusable sessions (recommended)

New configurations use session authentication by default. Set the application's login settings to a page element that only appears after successful authentication:
```json
"login": {
  "mode": "session",
  "url": "/login",
  "readySelector": "nav[data-testid=authenticated-navigation]"
}
```
Choose a selector that actually matches your app and set startPath to the authenticated landing page. Existing manual and credentials modes continue to work.

```sh
npm run snapshot -- login lure
npm run snapshot -- auth-status lure
npm run snapshot -- run campaign-management
npm run snapshot -- run-all lure
npm run snapshot -- logout lure
```

The login command opens a visible browser, you sign in directly (including MFA), and confirm in the terminal. The engine verifies the authenticated landing screen before saving state. Later session-mode runs default to headless; use --headed for debugging. If the session is missing or expired, run login again. logout removes the local saved session; it does not revoke the server-side login. Each workflow opens an isolated browser context using the same saved state.

Sessions use Playwright cookies, local storage and IndexedDB for the application's origin, with compatible parent-domain cookies; unrelated origin state is discarded. State is stored under ~/.snapshot-studio/auth/<project-hash>/<app-id>.json, outside the app repository. SNAPSHOT_HOME can override the private storage root. On Unix, directories and files are restricted to owner-only permissions; files are **not encrypted** and should be treated as credentials. Windows relies on user filesystem ACLs. The app must support reusable browser state; SSO flows requiring IdP cookies, sessionStorage, device-bound authentication or state outside the app origin may require another login. Existing request safeguards can block token-refresh POSTs; do not enable write endpoints to workaround this.

### Short-lived sessions

Some sign-in systems (Clerk and other token-based providers) expire the session quickly and renew it with a request that replay would otherwise block. List those renewal addresses in the application's login settings; `*` stands for exactly one path segment:
```json
"sessionRefreshUrls": [
  "https://clerk.example.com/v1/client/handshake",
  "https://clerk.example.com/v1/client/sessions/*/touch",
  "https://clerk.example.com/v1/client/sessions/*/tokens",
  "https://clerk.example.com/v1/client/sessions/*/tokens/*"
]
```
Snapshot Studio lets through only POST requests and GET page navigations to those addresses, and keeps their hosts' cookies with the saved session. List renewal endpoints only, never endpoints that change data. Run login again after changing this setting.

For all session-mode apps, renewed cookies are saved after a verified run, recording or status check; a signed-out page never replaces the saved session. A saved session that can be renewed is a longer-lived credential, so protect it accordingly.

## Install as a Claude Code plugin

In Claude Code (Node.js 22.18+ required):
```
/plugin marketplace add Sixth-Rhino/snapshot-studio
/plugin install snapshot-studio@sixth-rhino
```
Restart Claude Code, then type /snapshot-studio:snapshot init in the project you want to capture. On first use the skill asks before installing Playwright and Chromium. Each application's configuration, workflows and screenshots live in .snapshot-studio/<app>/ in your project; add .snapshot-studio/ to its .gitignore. Saved logins are tied to that folder's path, so log in again if you move it. For login and recording the skill gives you a command to run in your own terminal. Releases reach installed copies when the version in .claude-plugin/plugin.json changes.

To try a local checkout without installing: claude --plugin-dir /path/to/snapshot-studio

