# TASK_BOARD

Last updated: 2026-11-28 by Claude. Owner column shows who does the work. Status: Done, Next, Blocked.

## Done

| ID | Task | Owner | Evidence |
|---|---|---|---|
| T-001 | Audit Drive, Make and Notion (read-only) | Claude | Findings in PROJECT_STATE.md |
| T-002 | Pipeline Sketch v2: free apps in blue, best pick in purple, others in black, viral-content template, platform picker | Claude | `interface/pipeline-sketch.html`, headless load with no JS errors |
| T-003 | Make scenario: Lead Finder | Claude | `make/lead-finder.blueprint.json`. Not run. |
| T-004 | Make scenario: Viral Content Engine | Claude | `make/viral-content-engine.blueprint.json`. Not run. |
| T-005 | Shared repo set up with state files, ownership and secret guard | Claude | This commit |

## Next (in priority order)

| ID | Task | Owner | Depends on |
|---|---|---|---|
| T-010 | Review the repo against `Supervisor_Worker_Operations.md`. Write findings to `docs/reviews/`. | KY | none |
| T-011 | Decide how the Task Log schema maps onto the engine: unified log, per-type logs, or both. Record in DECISIONS.md. | KY proposes, owner approves | T-010 |
| T-012 | Add idempotency keys, attempt counting, duplicate blocking and a `controlled_failure_test` path to the engine | Claude | T-011 |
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
