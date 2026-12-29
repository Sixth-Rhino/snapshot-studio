# Snapshot Studio

Repeatable screenshots of web applications, including ones behind a login. Record a path through your app once, then replay it whenever you want fresh screenshots.

It runs locally (TypeScript, Playwright and JSON files; no database or AI API), from the terminal or as a Claude Code plugin.

## Quick start

You need Node.js 22.18 or later (24 recommended).

```sh
npm install
npx playwright install chromium
npm run snapshot -- --root projects/my-app init my-app
```

`--root` is the folder that holds one app's configuration, workflows and screenshots. Without it, the current folder is used. `projects/` is ignored by Git.

Edit `projects/my-app/applications.json`:

| Setting | What to put there |
|---|---|
| `baseUrl` | Your app's address, such as `https://staging.example.com/` |
| `startPath` | The page you land on after signing in, such as `/admin/` |
| `login.url` | Optional sign-in page, such as `/login` |
| `login.readySelector` | A CSS selector matching exactly one element that appears only when signed in |

`init my-app` creates the app `my-app` (without a name it is called `app`) and a one-screen `dashboard` workflow. Then sign in, and take your first screenshot:

```sh
npm run snapshot -- --root projects/my-app login my-app
npm run snapshot -- --root projects/my-app run dashboard
```

The run prints the path to an `index.html` gallery.

## Commands

Add `--root <folder>` to each.

| Command | What it does |
|---|---|
| `init [app]` | Create starter configuration |
| `login <app>` | Sign in and save the session |
| `auth-status <app>` | Check the saved session |
| `logout <app>` | Delete the saved session (does not sign you out on the server) |
| `record <app> <workflow> [--append\|--replace]` | Record a workflow, add to it, or record it again |
| `list` | List workflows |
| `validate <workflow>` | Check a workflow file |
| `run <workflow> [--only <capture>] [--size <name=WxH>] [--headed\|--headless] [--base-url <url>]` | Take screenshots, once per `--size` if given |
| `run-all <app> [--headed\|--headless] [--base-url <url>]` | Run every workflow for an app |
| `runs <workflow>` | List its runs, oldest first |
| `compare <workflow> [--from <run>] [--to <run>] [--size <name>] [--tolerance <0-255>]` | Show what changed between two runs |

Run them as `npm run snapshot -- --root <folder> <command>`.

## Record a workflow

```sh
npm run snapshot -- --root projects/my-app record my-app client-tour
```

Click through your app in the browser that opens. A toolbar at the top centre has:

- **Capture** (or **Ctrl+Shift+S**, useful while a dialog is open): mark this screen. The name comes from the dialog or page heading, plus any selected tab.
- **Hide**: then click a name, figure or area to mask it in screenshots. A short name is masked wherever it appears; anything else is masked where it is.
- **Done**: save the workflow.

The terminal also accepts `capture [name]`, `wait <milliseconds>`, `done` and `discard`. A workflow needs at least one capture, so **Done** without one keeps recording. Screenshots are taken when you **run** it, so the toolbar never appears in them.

Only clicks are recorded: not typing, keyboard navigation, address-bar actions, drag-and-drop or anything inside iframes. Clicks in forms and on destructive-looking labels are blocked.

Table rows are found by name (`containsText`), so reordering and changing counts or dates don't break replay. Other clicks expect the same label (`expectedText`); remove it from the JSON if the label changes often. Add `goto` or `wait` steps by hand where needed. Workflows can contain record names, so review them before sharing.

To add screens later, run the same command with `--append`. It replays the existing steps, then records from where they end and adds the new steps; the toolbar appears once the replay finishes. If an old step no longer works, it stops and leaves the file unchanged. It can't insert steps in the middle; edit the JSON for that.

## Workflow options

- **Screen size:** `viewport` sets `width`, `height` and `deviceScaleFactor`. Recordings start at 1920×1080, scale 1.
- **Several screen sizes:** `viewports` lists named sizes, and one run takes every screenshot at each, such as desktop, tablet and phone. Each size gets its own folder and gallery inside the run, with an index page linking them. `--size mobile=390x844@2` (name, width×height, optional scale) on `run` replaces the list for that run and can be repeated. At most six sizes. `viewport` still sets the size for a workflow without a list.
- **Steps for some sizes only:** add `"sizes": ["phone", "tablet"]` to any step to run it only at those sizes, for example opening a menu that exists only on small screens: `{"action":"click","target":{"css":"button[aria-label=\"Open navigation\"]"},"sizes":["phone","tablet"]}`. At other sizes the step is recorded as skipped. A run without named sizes skips every such step, and a size name that the run doesn't have stops it before it starts. Many apps also hide their main navigation on small screens, so pick a `readySelector` that is visible at every size.
- **Waiting for the screen:** before each screenshot the tool waits for the page's network traffic to stop (up to 2.5 seconds, since some apps never go quiet) and for its text and layout to stop changing (up to 8 seconds in all). `settleMs` still sets the short pause after each click or navigation.
- **Page length:** captures include the whole page, including large panels that scroll on their own (up to 8000 pixels tall). Set `fullPage: false` for the visible area only.
- **Hiding sensitive content:** the Hide button saves `maskText` and `maskSelectors` in the workflow. `maskSelectors` on the app covers every workflow, and `masks` covers one capture. Masks apply to images only, not to capture names, addresses or the workflow file, so check screenshots before sharing.
- **Discovery:** follow the visible links from a screen and capture each page. It won't find tabs or dialogs.

```json
{"action":"discover","name":"campaign-sections","selector":"nav a[href], main a[href]","maxDepth":2,"maxPages":15,"sampleRecords":true}
```

`sampleRecords` (on by default) captures one of each kind of record page. See `examples/campaign-management.json` for a sample workflow.

Each run creates `captures/<app>/<workflow>/<timestamp>/` with the screenshots, `manifest.json` and the gallery. If a navigation step fails, the run stops so it can't capture the wrong screen. A failed step saves `failed-step-<number>.png`, showing what was on screen (masked like other captures), and the gallery links to it. There is no such image if the run fails before the app opens, such as with an expired login.

## Comparing runs

`compare <workflow>` lines up two runs by capture name and shows what changed: with no options, the run before the latest against the latest. Use `runs <workflow>` to see the names, then `--from` and `--to` to pick others (`latest` and `previous` also work). A workflow with several sizes is compared size by size; `--size mobile` limits it to one.

Each screenshot is reported as unchanged, changed (with the share of pixels that differ), added or removed. The report is `captures/<app>/<workflow>/compare/<later>-vs-<earlier>/index.html`, showing before, after and a difference image (changes in red) for each changed screenshot, plus `report.json`. The command exits with 0 when nothing differs, 1 when something does, and 2 when it couldn't compare (such as a missing run or an unreadable screenshot), so a script can tell a difference from a failure.

A pixel counts as changed when a colour channel differs by more than 16 out of 255, which ignores slight anti-aliasing; `--tolerance` changes that. Dates, counts and names that change from day to day show up as differences, so mask them (see Hide) to keep the report about layout.

### Before and after a fix

`--base-url` runs a workflow at another address without changing `applications.json`, for example staging and then a pull request preview. Both runs are saved together, so `compare` lines them up:

```sh
npm run snapshot -- --root projects/my-app run client-tour --headless
npm run snapshot -- --root projects/my-app run client-tour --headless --base-url https://pr-123.example.com/
npm run snapshot -- --root projects/my-app compare client-tour
```

In a pipeline, use the `credentials` or `none` sign-in mode with `--headless`. A saved session works only at the address it was made for, so `--base-url` refuses a different one in `session` mode. With `credentials`, the username and password are entered at the address you give, so use only addresses you trust.

### On every bug-fix pull request (GitHub Actions)

This repository is also a GitHub Action. For each bug-fix pull request it snaps both addresses, compares them, writes a summary on the workflow run and uploads the images and report as an artifact.

1. In your app's repository, commit `applications.json` and `workflows/` to a folder such as `snapshots/my-app`. Ignore its `captures/` and `.env`.
2. Copy [`examples/bug-fix-snapshots.yml`](examples/bug-fix-snapshots.yml) to `.github/workflows/`, and set `root`, `workflows` and `allowed-hosts`.
3. If the app has a login, set `login.mode` to `credentials` (see Signing in) and save a read-only test account as the repository secrets `SNAPSHOT_USERNAME` and `SNAPSHOT_PASSWORD`. A sign-in saved with `login` stays on your computer and can't be used.
4. Put both addresses in the pull request description:

```
Before: https://staging.example.com/
After: https://pr-123.preview.example.com/
```

Without either line the job is skipped with a note; with only one it fails. Both addresses must be running when the job starts; editing the description runs it again. Differences don't fail the job, but an unfinished run does.

Whoever writes the pull request chooses the addresses, and the test login is typed there, so list only hosts you control in `allowed-hosts`; avoid shared ones such as `*.vercel.app`. Pull requests from forks don't receive secrets. Anyone who can read the repository can download the artifact, so use demo data, especially if the repository is public.

## Signing in

### Saved session (default)

`login` opens a browser where you sign in yourself, including SSO or MFA; press Enter in the terminal when you're on the signed-in page. Later runs reuse the session headlessly. If it expires, log in again.

```json
"login": { "mode": "session", "url": "/login", "readySelector": "nav[data-testid=main-navigation]" }
```

Cookies, local storage and IndexedDB for your app are stored in `~/.snapshot-studio/auth/` (change with `SNAPSHOT_HOME`). The files are readable only by you but **not encrypted**, so treat them as passwords. Sessions are tied to the `--root` path. Apps that keep the sign-in in `sessionStorage`, or tie it to the device, can't reuse one.

### Short-lived sessions

Some providers, such as Clerk, expire a session within minutes and renew it with a request that replay would block. List those addresses in `login`; `*` stands for exactly one path segment:

```json
"sessionRefreshUrls": [
  "https://clerk.example.com/v1/client/handshake",
  "https://clerk.example.com/v1/client/sessions/*/touch",
  "https://clerk.example.com/v1/client/sessions/*/tokens",
  "https://clerk.example.com/v1/client/sessions/*/tokens/*"
]
```

Only POST requests and GET page navigations to these addresses are let through, and their hosts' cookies are saved. List renewal endpoints only. Log in again after changing this. A renewable session stays valid longer, so protect the saved file accordingly.

### Other modes

- `none`: public pages.
- `manual`: sign in on every run (headed only).
- `credentials`: fill in a username and password form automatically:

```json
"login": {
  "mode": "credentials",
  "url": "/login",
  "usernameEnv": "APP_USERNAME",
  "passwordEnv": "APP_PASSWORD",
  "usernameSelector": "input[type=email]",
  "passwordSelector": "input[type=password]",
  "submitSelector": "button[type=submit]",
  "readySelector": "nav"
}
```

Put the two variables in a `.env` file in your `--root` folder, and never commit it.

## Claude Code plugin

```
/plugin marketplace add Sixth-Rhino/snapshot-studio
/plugin install snapshot-studio@sixth-rhino
```

Restart Claude Code, then type `/snapshot-studio:snapshot init` in your project. On first use the skill asks before installing Playwright and Chromium. App data lives in `.snapshot-studio/<app>/` in your project; add `.snapshot-studio/` to its `.gitignore`. For `login` and `record`, the skill gives you a command to run in your own terminal.

| Task | Type in Claude |
|---|---|
| Get started, or see what to do next | `/snapshot-studio:snapshot help` |
| Set up an app | `/snapshot-studio:snapshot init my-app` |
| Sign in, record | `/snapshot-studio:snapshot login my-app`, `… record my-app client-tour` |
| List and run workflows | `/snapshot-studio:snapshot list`, `… run client-tour`, `… run-all my-app` |
| Several sizes, compare runs | `… run client-tour --size phone=390x844`, `… compare client-tour` |

To use a different data folder, name it after the command, for example `… list using /path/to/folder`.

To try a local checkout without installing: `claude --plugin-dir /path/to/snapshot-studio`. Installed copies update when the version in `.claude-plugin/plugin.json` changes.

## Safety

Use a read-only account, preferably on staging or demo data. During replay and recording, write requests (other than any you allow) and new WebSockets are blocked, navigation is limited to your app, and destructive-looking clicks are refused. This is **best effort, not a security boundary**: a GET request or your own actions in the browser can still change data.

If screens come up blank because they load data with POST requests, list those exact paths in `readOnlyPostPaths`, but only if they never change data.

Screenshots and manifests can contain private information. Nothing is sent to an AI service; the browser makes only your app's usual requests.

## Development

| Command | What it runs |
|---|---|
| `npm test` | Unit and CLI tests (no browser) |
| `npm run typecheck` | Strict TypeScript check |
| `npm run test:browser` | Browser tests against a local fixture app |
| `npm run test:all` | Unit and browser tests |
| `npm run test:coverage` | Coverage, with an 85% minimum for core lines (excluding the in-page toolbar script, which the browser tests exercise) |

There is no build step. Set `SNAPSHOT_CHROMIUM` to use a particular Chromium binary. Failed browser tests keep their output (see `SNAPSHOT_TEST_OUTPUT`).

Commit messages and pull request titles use [Conventional Commits](https://www.conventionalcommits.org). `npm install` turns on a hook that checks commit messages, and CI checks pull request titles.

## License

[MIT](LICENSE)
