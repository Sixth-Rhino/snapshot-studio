Workflows are stored under the project root's workflows/ directory, applications in applications.json. Actions: goto (path), click (target.css plus optional index and expectedText), wait (selector/state or ms), capture (name/fullPage/masks), discover (name/selector/maxDepth/maxPages/sampleRecords).

The app scope and HTTP safety restrictions are enforced on replay after login. GET endpoints may still have side effects, so only use staging/read-only accounts. Do not include mutation controls. Keep screenshots, JSON manifests, and credentials private. Workflows may contain internal URLs and UI labels; review before sharing.

Session configuration: login.mode=session, login.url (optional), login.readySelector (required authenticated-only selector), and authenticated startPath, and login.sessionRefreshUrls (optional: exact renewal URLs for short-lived sessions, * for one path segment; never data-changing endpoints). CLI login APP opens a browser and stores only app-scoped state in private home storage. Never inspect session files. auth-status APP verifies login; logout APP removes the local session. Session-mode replay is headless by default.

Click targets may use containsText instead of index/expectedText: among elements matching css, exactly one must have a line or cell of text equal to it (suited to table rows).
