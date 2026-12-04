# PROJECT_STATE

Last updated: 2026-11-28 by Claude (lead implementation engineer)

This file is the checkpoint. Read it first, then HANDOFF.md. Do not rely on any earlier chat.

## Objective (owner's words, condensed)

Build a personal AI Automation Factory and Autonomous Operations Supervisor. The owner describes an outcome in plain language, and the system designs, connects, tests, deploys, runs, monitors and repairs the automation as far as is technically possible. "Understanding establishes possibility. Execution establishes evidence."

Constraints from the owner:
- Reuse existing work. Do not restart, redesign or unnecessarily expand.
- Do not overwrite original architecture documents or disrupt unrelated workflows.
- Never put credentials or API keys in this repo.

The owner's directive was cut off after section B (Master Supervisor). Sections C onward have not been received. See BLOCKERS.md B-006.

## Team

| Role | Who | Does |
|---|---|---|
| Owner | Shortii (U See It LLC) | Final decisions, sign-ins, credential rotation, approvals |
| Lead implementation engineer | Claude | Builds, runs, records evidence, keeps state files current |
| Architecture, review, testing, verification | KY (ChatGPT) | Proposes architecture, reviews code, writes independent tests, verifies claims |

## Component map and ownership

One owner per path. Everyone else proposes changes through HANDOFF.md "Requests" or a branch named `<author>/<topic>`, and the owner merges. Never edit a path you do not own without a request.

| Path | What it is | Owner |
|---|---|---|
| `src/**` | Supervisor, six workers, integrations, HTTP entrypoint | Claude |
| `interface/**` | Pipeline Sketch (natural-language interface prototype) | Claude |
| `make/**` | Exported Make.com scenario blueprints (secrets removed) | Claude |
| `scripts/**`, `package.json`, `.gitignore` | Tooling and secret guard | Claude |
| `test/**` | Existing unit tests | KY owns new tests. Claude may edit existing tests only with a DECISIONS.md entry. |
| `DECISIONS.md` | Architecture decisions | KY proposes, Claude records implementation status |
| `PROJECT_STATE.md`, `TASK_BOARD.md`, `HANDOFF.md`, `BLOCKERS.md` | Coordination | Claude |
| `TEST_RESULTS.md` | Evidence log | Claude appends its own runs. KY appends independent verification under its own heading. |
| `docs/reviews/**` | Review notes | KY |

## What exists (verified 2026-11-28)

| Piece | State | Evidence |
|---|---|---|
| Supervisor + 6 workers (Node, zero dependencies) | Working, in-memory defaults | `npm test`: 37 of 37 pass, Node v22.23.5 |
| HTTP entrypoint (`src/index.js`) | Implemented, not deployed anywhere | Endpoints listed in README.md. No live run recorded. |
| Real integrations (Notion, Stripe signature check, Anthropic, Reddit, Resend) | Coded behind env vars | Not exercised against live services |
| Pipeline Sketch (`interface/pipeline-sketch.html`) | Front end only. Connections are simulated. | Loaded once in headless Chromium, no JS errors. Also published privately as a Claude artifact (link held by the owner). |
| Make scenario "Lead Finder (from Pipeline Sketch)" id 7177018 | Built, inactive, unconnected | Never run (0 executions) |
| Make scenario "Viral Content Engine (topic in subject line)" id 7193742 | Built, inactive, unconnected | Never run (0 executions) |
| Make scenario "Integration Notion" id 5426067 | Pre-existing, inactive | 1,402 past runs, 0 errors, last edited 2026-06-18 |
| Notion "Supervisor Task Log" database | Schema built, empty | 0 rows. The code does not write to it yet. |
| Drive folder "U See It – Supervisor Build" | Seven instruction files are all `[PLACEHOLDER]` | Read all seven on 2026-11-28 |
| `Supervisor_Worker_Operations.md` (Drive) | Full spec, read-only for Claude | Source of the architecture in this repo |

## Worker integration status (2026-12-04, commit fec2f60 on `claude/worker-integration`)
All six workers have `execute(assignment)` returning the shared envelope (`src/workers/contract.js`). Verified on fixtures only: 51 of 51 tests pass, secret scan clean. Not done here and owned by others: persistent task store and Notion/Make logging (Dotty), endpoint security (Codex). Existing methods (`classify`, `draft`, `handle`, `run`, `generate`) are unchanged except where D-010 required it.

## Integration readiness (2026-12-04)
Workers need a caller-provided `taskId`, and cannot report `completed` without verification evidence (D-011). Interface for Dotty: `docs/worker-execution-interface.md`. Make audit and worker-to-module map: `docs/make-worker-map.md`. 58 of 58 tests pass. The HTTP server must not be exposed or deployed until Codex's security controls and Dotty's persistence layer are integrated and verified.

## Research sources (2026-12-04, Phase 3)
Reddit is no longer required. Six adapters sit behind `ResearchClient` with merge and first-success fallback. 85 of 85 tests pass. Findings are split into five classes with owner-review records for new opportunities; CFPB complaints are aggregate-only (D-013). Default sources: CFPB, Federal Register, gov RSS, official Hacker News, GitHub; Stack Exchange and Algolia are opt-in. Live verification: GitHub only (sandbox network). Terms and limits, with what is verified and what is not, are in `docs/research-sources.md`. Zoho connection 12672151 is attached to Lead Finder's Create Draft module; see `docs/make-worker-map.md`.

## Known gaps between spec, code and Notion

1. The Notion Task Log has Idempotency Key, Attempts, Make Execution ID, Test Run, and the statuses Duplicate Blocked and Needs Manual Review. `src/` has no idempotency, duplicate blocking, attempt tracking or failure test. It logs to six per-type databases (leads, emails, fulfillment, renewals, intelligence, content), not to the Task Log.
2. The Pipeline Sketch cannot reach the engine. Nothing connects `interface/` to the HTTP endpoints, and a published page cannot safely hold secrets. See BLOCKERS.md B-005.
3. No scenario in Make calls the engine. The two scenarios built so far are standalone pipelines.
4. The seven Drive instruction files have no content. The real behavior is in `src/` and the ops doc.

## How to run

```bash
npm test      # 37 tests, node:test, no dependencies
npm start     # HTTP server on :8787 or $PORT
bash scripts/check-no-secrets.sh   # run before every commit
```

Environment variable names are in README.md. Values live only in the host environment or in Make connections, never in this repo.

## Conventions

- Branches: `claude/<topic>`, `ky/<topic>`. The default branch is `claude/supervisor-worker-operations-0rcwge` because that is the only branch the repo had. See BLOCKERS.md B-008.
- Commits are small and say what changed and why.
- Every claim of "works" needs a line in TEST_RESULTS.md. If it was not run, it is listed as not run.
- Make scenarios stay inactive until their connections are set up and a test run is recorded.

## Session-end checklist (either model)

1. Run `npm test` and `bash scripts/check-no-secrets.sh`.
2. Update TEST_RESULTS.md, TASK_BOARD.md and BLOCKERS.md.
3. Update this file's "Last updated" line and the tables above if anything changed.
4. Add a dated entry to HANDOFF.md.
5. Commit and push.
