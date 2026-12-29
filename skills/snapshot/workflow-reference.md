Workflows are stored under the project root's workflows/ directory, applications in applications.json. Actions: goto (path), click (target.css plus optional index and expectedText), wait (selector/state or ms), capture (name/fullPage/masks), discover (name/selector/maxDepth/maxPages/sampleRecords).

The app scope and HTTP safety restrictions are enforced on replay after login. GET endpoints may still have side effects, so only use staging/read-only accounts. Do not include mutation controls. Keep screenshots, JSON manifests, and credentials private. Workflows may contain internal URLs and UI labels; review before sharing.

Session configuration: login.mode=session, login.url (optional), login.readySelector (required authenticated-only selector), and authenticated startPath, and login.sessionRefreshUrls (optional: exact renewal URLs for short-lived sessions, * for one path segment; never data-changing endpoints). CLI login APP opens a browser and stores only app-scoped state in private home storage. Never inspect session files. auth-status APP verifies login; logout APP removes the local session. Session-mode replay is headless by default.

Click targets may use containsText instead of index/expectedText: among elements matching css, exactly one must have a line or cell of text equal to it (suited to table rows).

viewport sets one screen size (width, height, optional deviceScaleFactor). viewports is a list of up to six named sizes (name plus the same fields); a run then takes every capture at each size, into one folder per size. CLI run --size name=WxHEIGHT[@scale] (repeatable) replaces the list for that run.

CLI runs WORKFLOW lists runs, oldest first. CLI compare WORKFLOW [--from RUN] [--to RUN] [--size NAME] [--tolerance 0-255] compares two runs (default: previous against latest) by capture name and size, writes an HTML report with difference images under captures/APP/WORKFLOW/compare/, and exits 0 if nothing differs, 1 if anything differs and 2 if it could not compare. CLI run and run-all accept --base-url URL to replace the app's baseUrl for that run.

Any step may have sizes (a list of size names): it then runs only at those sizes, and is skipped at others and in runs without named sizes. Use it for steps that exist only on some screens, such as opening a mobile menu. readySelector must be visible at every size you run.
