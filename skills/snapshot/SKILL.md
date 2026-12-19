---
name: snapshot
description: Configure, record, validate, and replay Snapshot Studio workflows to capture application screenshots locally. Use only when the user invokes /snapshot.
disable-model-invocation: true
argument-hint: "[init|list|record APP WORKFLOW|validate WORKFLOW|run WORKFLOW|run-all APP]"
---
# Snapshot Studio
Run named, deterministic Playwright screenshot workflows. Do not create video or documentation.

## Procedure
1. Locate the installed Snapshot Studio repository (look for the root package.json named snapshot-studio). If unavailable, ask the user for the path. Do not download or install anything without permission.
2. If setup is missing, explain that the user runs `npm install` and `npx playwright install chromium` from the repository; ask before installing on their behalf.
3. Interpret $ARGUMENTS as one of the commands below. Never interpolate an untrusted argument into a shell string; validate IDs as lowercase alphanumeric, hyphen, underscore, and quote filesystem paths. For an unspecified operation ask which action to perform.
4. For record/run, verify the app URL and chosen workflow. Ask the user to use staging/demo and a read-only account; get confirmation before interacting with a live application. Do not put a password in the conversation, command-line arguments, workflow, or manifest. For manual login/recording, show the command for the user to execute in their interactive terminal.
5. Execute from the Snapshot Studio root, or provide the exact interactive command as appropriate. Report the actual exit status, output paths, screenshot count, and failures based on the manifest. Do not claim success for a partial run.

## Commands
- `npm run snapshot -- init` — create local JSON files if absent.
- `npm run snapshot -- list` — list saved workflows.
- `npm run snapshot -- record APP WORKFLOW` — open Chromium and mark captures in the terminal.
- `npm run snapshot -- validate WORKFLOW` — validate JSON.
- `npm run snapshot -- run WORKFLOW` — replay the workflow.
- `npm run snapshot -- run WORKFLOW --only CAPTURE` — replay prerequisites and save only the named capture.
- `npm run snapshot -- run-all APP` — run all workflows for one app.

A credential-configured application can use `--headless`; manual login requires a headed browser. Never bypass the safety checks or enable mutation endpoints to force a workflow to work. See [workflow-reference.md](workflow-reference.md) and the installed project's README for configuration.
