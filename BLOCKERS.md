# BLOCKERS

Last updated: 2026-11-28 by Claude. Each blocker names who can clear it. "Owner" means Shortii.

| ID | Blocker | Who clears it | Effect |
|---|---|---|---|
| B-001 | Plaintext credential files sit in the Drive folder `U See It – Supervisor Build/api_keys`. They cover payment, Reddit, AI, email and Notion services. Claude listed the file names and did not open any file. Sharing settings were not checked. | Owner | Security risk. Rotate the credentials, then store secrets in Make connections or host environment variables only. |
| B-002 | KY's access to this private repo is not set up, and how KY reaches GitHub is unknown. | Owner | KY cannot read or push until the owner grants access or relays files. Until then, HANDOFF.md carries everything KY needs. |
| B-003 | Make connections need the owner's own sign-ins: Zoho Mail, Anysite, Google Sheets, and Buffer profile selection. Claude cannot create accounts or enter passwords. | Owner | No Make scenario can run (T-019, T-021). |
| B-004 | Claude could not fetch the Buffer profile list through Make's API (token error). | Owner | Platforms must be picked inside Make's Buffer module. |
| B-005 | A published page cannot safely hold secrets, and nothing connects `interface/` to the engine. A hosting and authentication decision is needed. | KY proposes, owner approves (T-015) | The Pipeline Sketch cannot activate, pause or monitor anything yet. |
| B-006 | The owner's directive was cut off after section B. Sections C onward are missing. | Owner | The remaining architecture layers cannot be planned. |
| B-007 | Make plan limits (operations per month) are unknown. | Owner | Cost estimates in the interface cannot be accurate. |
| B-008 | The repo has no `main` branch. Its only branch, `claude/supervisor-worker-operations-0rcwge`, is the default. | Owner | Cosmetic, but KY and Claude should agree whether to rename it. |
| B-009 | The Drive copy of `Supervisor_Worker_Operations.md` is read-only for Claude. Seven Drive instruction files are placeholders. | Owner approves sync (T-014) | Docs in Drive and code in this repo can drift apart. |
| B-010 | The persistent task layer (T-012), endpoint security (T-022) and the orchestrator-to-envelope hookup (T-023) are owned by Dotty and Codex. None of that code is on this branch. Until it lands, workers can be called and verified in isolation but nothing persists, nothing is deduplicated across restarts, and the HTTP routes are still unauthenticated. | Dotty, Codex | Do not deploy or expose the server. The unauthenticated routes and the optional Stripe check from KY's review are still open. |
| B-011 | No live test was run for the workers: Reddit retrieval, Zoho draft creation, Notion Task Log writes and Make scenario 7296210 were not executed. No NOTION_TOKEN is available to the engine, and the Drive credential files were deliberately not opened. | Owner approves a live read-only run | Worker behavior is proven on fixtures only. |
