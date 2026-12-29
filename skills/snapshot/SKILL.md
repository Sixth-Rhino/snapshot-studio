---
name: snapshot
description: Configure, authenticate, record, validate and replay local Snapshot Studio screenshot workflows. Invoke explicitly when capturing application screens.
disable-model-invocation: true
argument-hint: "[help|init APP|list|login APP|auth-status APP|logout APP|record APP WORKFLOW|validate WORKFLOW|run WORKFLOW|run-all APP|runs WORKFLOW|compare WORKFLOW]"
---
# Snapshot Studio

Run deterministic screenshot workflows only; do not generate videos or documentation.

## Locate the CLI and data

TOOL is the folder holding the code. As an installed plugin it is ${CLAUDE_PLUGIN_ROOT}. As a standalone skill where that variable isn't resolved, locate the Snapshot Studio source checkout or ask the user for its location.

DATA is one folder per application, holding applications.json, workflows/ and captures/. Use the folder the user names. Otherwise look for folders containing applications.json under ${CLAUDE_PROJECT_DIR}/.snapshot-studio/; use it if there is exactly one, ask if there are several, and for init create ${CLAUDE_PROJECT_DIR}/.snapshot-studio/APP/. Never keep application data inside TOOL when it is an installed plugin: updates replace that folder.

Run the CLI with absolute, quoted paths:
```sh
node "TOOL/packages/cli/src/index.ts" --root "DATA" COMMAND
```
Never interpolate unchecked user arguments into shell commands. Validate IDs (lowercase letters, numbers, hyphens, underscores). Do not inspect or transmit session-state files, cookies, tokens, passwords, .env files or Keychain data.

## First-time setup

Before the first command, check that node --version is 22.18 or later and that TOOL/node_modules/playwright exists. If it does not, or Chromium is reported missing, ask before installing anything, then run:
```sh
cd "TOOL" && npm install --no-audit --no-fund && npx playwright install chromium
```
This repeats after a plugin update. After init, suggest adding .snapshot-studio/ to the project's .gitignore: it holds application addresses, record names and screenshots.

## Help

With no arguments, help, or a question about how to use it, explain rather than act. This needs no setup, installation or live app. Look at DATA to see how far the user has got, say what their next step is, and give that command with their own app and workflow names. Keep it short and use this as the source:

Snapshot Studio records a path through a web app once, then takes fresh screenshots whenever you run it.

1. `/snapshot-studio:snapshot init my-app` creates the settings. Set the app's address (baseUrl), the page after sign-in (startPath) and something only visible when signed in (readySelector).
2. `… login my-app` gives a terminal command. Sign in in the browser that opens, then press Enter.
3. `… record my-app tour` gives a terminal command. Click through the app. In the toolbar: **Capture** (or Ctrl+Shift+S) marks a screen, **Hide** masks a name or area, **Done** saves.
4. `… run tour` takes the screenshots and prints the gallery path.

Later: add screens with `record … --append`, list workflows with `list`, run all of an app's with `run-all my-app`. Take the same screens at several screen sizes with `run tour --size phone=390x844 --size tablet=768x1024`, and after the next run use `compare tour` to see what changed since the last one. If login has expired, run `login` again. If a run fails, the gallery shows what was on screen. Check screenshots for private information before sharing.

For a standalone copy of the skill the command is /snapshot instead of /snapshot-studio:snapshot.

## Operations

- init APP: create local JSON configuration if absent. Help the user set URL, startPath, and a positive authenticated-page readySelector.
- login APP: give the user the full node command, with TOOL and DATA filled in, to run in their own local interactive terminal. The browser opens for direct sign-in and MFA. Never ask for credentials in chat.
- auth-status APP: check the stored session in headless Chromium without reading credentials into Claude.
- logout APP: remove the stored local session only when explicitly requested; this does not sign the user out of the website.
- record APP WORKFLOW: give the user the full node command in the same way (add --append to add screens to the end of an existing workflow). They capture with the toolbar button or Ctrl+Shift+S in the browser, then press Done.
- list / validate WORKFLOW: inspect workflow metadata, not secrets.
- run WORKFLOW [--only CAPTURE] / run-all APP: replay saved workflows in headless mode for session authentication. If login is missing or expired, tell the user to run login APP locally, then retry only after they have logged in.

- runs WORKFLOW / compare WORKFLOW [--from RUN] [--to RUN] [--size NAME]: work on saved screenshots only, with no app access, so no confirmation is needed. compare exits 1 when screenshots differ; that is a result, not a failure. Exit 2 means it could not compare. Report which screenshots changed, by how much, and the path of the HTML report.
- run WORKFLOW --size NAME=WxH[@SCALE] (repeatable) takes the screenshots at each size in one run.
- run / run-all --base-url URL replays at another address, such as a preview, without changing applications.json. It does not work with a saved session from a different address. Credentials are entered at that address, so confirm it with the user first.

Verify the selected app URL and workflow before a live run. Use staging/demo and a read-only account; get confirmation before interacting with live applications. Do not disable safety guards, submit forms, or enable mutation endpoints. Report actual exit status, screenshot count, manifest path and failed steps; never claim a partial run succeeded. Read [workflow-reference.md](workflow-reference.md) for the JSON schema.
