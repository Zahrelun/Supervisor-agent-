# TASK_BOARD

Last updated: 2026-12-04 by Claude. Owner column shows who does the work. Status: Done, Next, Blocked.

## Done

| ID | Task | Owner | Evidence |
|---|---|---|---|
| T-001 | Audit Drive, Make and Notion (read-only) | Claude | Findings in PROJECT_STATE.md |
| T-002 | Pipeline Sketch v2: free apps in blue, best pick in purple, others in black, viral-content template, platform picker | Claude | `interface/pipeline-sketch.html`, headless load with no JS errors |
| T-003 | Make scenario: Lead Finder | Claude | `make/lead-finder.blueprint.json`. Not run. |
| T-004 | Make scenario: Viral Content Engine | Claude | `make/viral-content-engine.blueprint.json`. Not run. |
| T-005 | Shared repo set up with state files, ownership and secret guard | Claude | This commit |

| T-028 | Wire interchangeable research into the engine; report provider health and verify durable opportunity dedupe | Codex | Authenticated loopback tests and SQLite restart regression |
| CL-001 | Intelligence Worker: Opportunity Hunter, Problem Scanner, credibility, dedupe, timestamps, confidence | Claude | Commit fec2f60, tests in `test/workerContract.test.js` |
| CL-002 | Lead Classifier: confidence, uncertain flag, recommendations | Claude | Commit fec2f60 |
| CL-003 | Email Writer: draft-only, approval gate, Zoho draft payload | Claude | Commit fec2f60 |
| CL-004 | Content Worker: source attribution, owner-review only, publishing disabled | Claude | Commit fec2f60 |
| CL-005 | Fulfillment Worker: validation, duplicate guard, live-mode refusal | Claude | Commit fec2f60 |
| CL-006 | Renewal Worker: read-only report with notification windows | Claude | Commit fec2f60 |
| T-025 | Worker integration readiness: required stable task ID, no `completed` without evidence, interface doc, Make audit, readiness tests | Claude | Done 2026-12-04, see TEST_RESULTS.md and `docs/` |

## Next (in priority order)

| ID | Task | Owner | Depends on |
|---|---|---|---|
| T-010 | Review the repo against `Supervisor_Worker_Operations.md`. Write findings to `docs/reviews/`. | KY | none |
| T-011 | Decide how the Task Log schema maps onto the engine: unified log, per-type logs, or both. Record in DECISIONS.md. | KY proposes, owner approves | T-010 |
| T-012 | Persistent task execution: idempotency keys, attempt counting, duplicate blocking, recovery, `controlled_failure_test`, unified Notion/Make logging. **Reassigned to Dotty** by the owner's 2026-12-04 assignment. Claude's part is done: workers expose `execute(assignment)` and return the envelope in `src/workers/contract.js`. Claude does not build a competing task store. | Dotty | T-011 |
| T-026 | Phase 3: interchangeable research adapters (CFPB, Federal Register, Hacker News, Stack Exchange, GitHub, gov RSS), fallback client, Intelligence worker integration, source terms evaluation | Claude | `docs/research-sources.md`, `test/researchAdapters.test.js`, TEST_RESULTS.md |
| T-027 | Live check on the Windows machine. Independent verification of 2d013aa: 85 of 85, all six OK. First run 2026-12-04: no connection errors, 4 of 6 sources returned 0 items (see TEST_RESULTS.md). Re-run with `--probe` and paste full output. | Owner / KY | B-013 |
| T-022 | Endpoint security from KY's review: authenticate internal and form routes, require Stripe secret, body limit and schema validation, sanitized 500s, readiness endpoint. **Assigned to Codex.** | Codex | none |
| T-023 | Call `worker.execute()` from the orchestrator through the execution layer, and mirror each envelope to the Task Log | Dotty | T-012 |
| T-024 | Run Make scenario 7296210 once and correlate its execution ID to a Task Log row | KY / Dotty | T-012 |
| T-013 | Write independent acceptance tests for T-012 before it is built | KY | T-011 |
| T-014 | Write the seven agent instruction files in `docs/agents/` from the real code behavior. Sync to Drive only with owner approval. | Claude | none |
| T-015 | Decide the interface-to-engine bridge: hosting, authentication, where secrets live | KY proposes, owner approves | none |
| T-016 | Build a Make "Supervisor" scenario: webhook in, engine call, Task Log row out, with a recorded test run | Claude | T-012, T-015, B-003 |
| T-017 | Pipeline Sketch: estimated cost per step, detect existing Make connections, approve / activate / pause / monitor controls | Claude | T-015 |
| T-018 | Review the two Make blueprints for prompt-injection exposure and unintended posting | KY | none |
| T-019 | Run each Make scenario once with test input and record the result | Claude | B-003 |

## Blocked

| ID | Task | Blocker |
|---|---|---|
| T-020 | Directive sections C onward | Owner's message was cut off after section B (B-006) |
| T-021 | Activate any Make scenario | Connections need the owner's sign-ins (B-003) |

## Rules

- Claude moves cards for its own work. KY moves cards for its own work. Disagreements go in DECISIONS.md.
- A card is Done only when TEST_RESULTS.md has evidence for it or the card says why none applies.

| T-029 | Research refinement: five finding classes, owner-review records, complaint anonymity, relevance and source priority, terms check, Codex handoff | Claude | Done 2026-12-04, see TEST_RESULTS.md and `docs/handoffs/codex-research-client-integration.md` |
