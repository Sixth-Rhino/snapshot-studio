---
name: snapshot
description: Configure, authenticate, record, validate and replay local Snapshot Studio screenshot workflows. Invoke explicitly when capturing application screens.
disable-model-invocation: true
argument-hint: "[init|list|login APP|auth-status APP|logout APP|record APP WORKFLOW|validate WORKFLOW|run WORKFLOW|run-all APP]"
---
# Snapshot Studio

Run deterministic screenshot workflows only; do not generate videos or documentation.

## Locate the CLI and data

If installed as a Claude Code plugin, the tool code lives at ${CLAUDE_PLUGIN_ROOT}. Use that directory for the command (not for application data). If installed as a standalone skill and the variable isn't resolved, locate the Snapshot Studio source checkout or ask the user for its location. Use the user's chosen data directory; for a plugin default to a dedicated .snapshot-studio directory under ${CLAUDE_PROJECT_DIR}. Keep config/workflows/captures separate from the installed plugin. Do not inspect or transmit session-state files, cookies, tokens, passwords, .env files or Keychain data.

Run from the source/plugin root:
```sh
npm run snapshot -- --root "/absolute/path/to/user-data" COMMAND
```
Resolve those paths and commands explicitly; never interpolate unchecked user arguments into shell commands. Validate IDs (lowercase letters, numbers, hyphens, underscores). Quote paths. If dependencies are missing, ask before running npm install and npx playwright install chromium in the source/plugin root. Do not install anything automatically.

## Operations

- init: create local JSON configuration if absent. Help the user set URL, startPath, and a positive authenticated-page readySelector.
- login APP: tell the user to run the exact CLI command in their own local interactive terminal. The browser opens for direct sign-in and MFA. Never ask for credentials in chat.
- auth-status APP: check the stored session in headless Chromium without reading credentials into Claude.
- logout APP: remove the stored local session only when explicitly requested; this does not sign the user out of the website.
- record APP WORKFLOW: give the local interactive command to the user; mark capture points in their terminal.
- list / validate WORKFLOW: inspect workflow metadata, not secrets.
- run WORKFLOW [--only CAPTURE] / run-all APP: replay saved workflows in headless mode for session authentication. If login is missing or expired, tell the user to run login APP locally, then retry only after they have logged in.

Verify the selected app URL and workflow before a live run. Use staging/demo and a read-only account; get confirmation before interacting with live applications. Do not disable safety guards, submit forms, or enable mutation endpoints. Report actual exit status, screenshot count, manifest path and failed steps; never claim a partial run succeeded. Read [workflow-reference.md](workflow-reference.md) for the JSON schema.
