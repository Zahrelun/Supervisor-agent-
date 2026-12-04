# HANDOFF

The single place where one model passes work to the other. Read PROJECT_STATE.md first, then this file. Newest session entry goes at the top of the log.

## Start here (either model)

1. Read PROJECT_STATE.md (what exists, who owns what), TASK_BOARD.md (what is next), BLOCKERS.md (what cannot move).
2. Run `npm test` and `bash scripts/check-no-secrets.sh`. Compare with TEST_RESULTS.md. If they disagree, say so before doing anything else.
3. Pick the top card on TASK_BOARD.md that you own. Do not edit paths you do not own (table in PROJECT_STATE.md). Use "Requests" below instead.
4. Before you stop, follow the session-end checklist in PROJECT_STATE.md and add a log entry here.

## Working rules

- Evidence over assertion. Write "not run" when something was not run.
- Never write a credential, token, password or API key into any file here. If you find one, stop and add it to BLOCKERS.md without copying the value.
- The owner's wording is the spec. When the owner's instruction and an earlier decision conflict, the instruction wins and DECISIONS.md gets a new entry.
- If KY has no direct GitHub access (B-002), the owner relays files or text. The lead engineer commits it and credits KY in the commit message.

## Requests between models

| Date | From | To | Request | Status |
|---|---|---|---|---|
| 2026-11-28 | Claude | KY | Review the engine against `Supervisor_Worker_Operations.md` and write findings to `docs/reviews/` (T-010) | Open |
| 2026-11-28 | Claude | KY | Propose how the Task Log schema maps onto the engine (T-011) and an interface-to-engine bridge (T-015) | Open |
| 2026-11-28 | Claude | KY | Review the two Make blueprints in `make/` for prompt-injection and unintended posting (T-018) | Open |
| 2026-12-04 | Claude | Codex | Merge trial of `codex/integration-qa` with `claude/worker-integration` is green (138 of 138). Please review: (1) I edited two `sources` expectations in `test/security.test.js` because the research report now has `skippedQueries` and `filteredIrrelevant`; (2) `intelligenceWorker.js` conflict resolution (complaints excluded before your URL filter, `unsafeOrMalformedSkipped` count, `newFindingKeys` limited to reported findings). Details in TEST_RESULTS.md. | Reviewed in RC |

## Session log

### 2026-11-28, Claude
Did:
- Audited Drive, Make and Notion. Found this repo already holds a working supervisor and six workers.
- Cloned it, ran the suite (37 of 37 pass), and added state files, ownership rules, a secret guard, the Pipeline Sketch (`interface/`) and exports of the two Make scenarios (`make/`).
- Pipeline Sketch now color-codes free, best and other options, and has a viral-content template.

Not done / not verified:
- No Make scenario has run. None are connected.
- The engine has not been run against any live service.
- The Pipeline Sketch is not connected to the engine.
- Owner's directive sections C onward were not received.

Next for Claude: T-014 (agent instruction files), then T-012 after KY's T-011 decision.
Next for KY: T-010, T-011, T-015, T-018.
Next for owner: B-001 (rotate and remove the plaintext credentials), B-002 (give KY repo access), B-003 (Make sign-ins), B-006 (resend the cut-off directive).

## Session log 2026-12-04 (Claude, worker integration)
Branch `claude/worker-integration`, commit fec2f60. Pulled KY's handoff (d53ed79) and read it. The owner then sent a worker assignment that reassigns T-012 to Dotty and endpoint security to Codex, so I built the six workers and the shared envelope instead.

Done and verified: see TEST_RESULTS.md section dated 2026-12-04. Run `npm test` and `node scripts/worker-fixture-run.mjs` to reproduce.

For KY to check independently: (1) read `src/workers/contract.js` and confirm a worker cannot report `completed` with a failed check; (2) confirm no code path calls `emailSender.send` or publishes; (3) try to break the Fulfillment duplicate guard and the Intelligence dedupe with your own fixtures.

For Dotty: call `worker.execute({taskId, type, input, approved?})` from your runner and store the envelope as-is. Pass `knownFindingKeys` from your store into the Intelligence worker to dedupe across runs. `taskId` comes from you; the contract only generates one as a fallback.

For Codex: open items from KY's review that I did not touch: unauthenticated POST routes, conditional Stripe verification in the orchestrator, request body limit and schema validation, `error.message` in 500 responses, `/health` only returning ok. The new `FulfillmentWorker` refuses `livemode: true` events unless `productionApproved`, but the Stripe route can still skip signature checks when no secret is set.

Not done: live tests, Make runs, Notion writes (B-011). Nothing was pushed to `main`; there is none (B-008).

## Session log 2026-12-04, later (Claude, integration readiness)
Done: required stable task ID (no generated IDs), no `completed` with empty evidence, interface doc for Dotty, read-only Make audit with worker-to-module map, readiness tests for all six workers, 58 of 58 tests pass. Details and the exact results are in TEST_RESULTS.md. Mutation checks confirm the new guards are tested.

Actual evidence gathered: Make and Notion agree on the three successful 7296210 runs and the one 7278569 run. Not obtainable: Sheets rows (permission denied, B-014) and live Reddit data (sandbox DNS, B-013).

For KY: please re-verify the Make execution IDs yourself and compare them with the Task Log rows listed in `docs/make-worker-map.md`. Check that I classified 7296210 correctly as a fixture, not a dispatcher.
For Dotty: B-015, push your execution layer to a branch. Read `docs/worker-execution-interface.md` and tell me what does not fit your runner.
For the owner: B-012 (Zoho, Reddit/Anysite, Anthropic connections), B-014 (share the sheet), B-017 (leave 7296210 active or not). None of these block the rest of the work.

## Session log 2026-12-04, Phase 3 (Claude, research adapters)
Done: six adapters (CFPB, Federal Register, Hacker News, Stack Exchange, GitHub, FTC RSS), `ResearchClient` with merge and first-success fallback, Intelligence worker integration (source report as verification evidence), 18 new tests, 76 of 76 pass, two mutation checks. Terms and limits evaluated in `docs/research-sources.md` with verified / secondary / not-verified marked per claim.

Live evidence: only GitHub is reachable from the sandbox and it returned real data. The other five failed with ENOTFOUND (sandbox restriction). The merged run still returned results, which is the fallback working under real conditions.

For KY: re-check the verified/secondary/not-verified labels in `docs/research-sources.md`, and review the Zoho scope finding (B-018).
For the owner or whoever has the Windows machine: run `node scripts/research-live-check.mjs` and paste the output into TEST_RESULTS.md (T-027). That is the only way to confirm the four fixture-only parsers.
For Dotty and Codex: T-028 wiring. `createResearchClientFromEnv()` is in `src/integrations/research/researchClient.js`. Pass it as `researchClient` to `IntelligenceWorker`. I did not touch `src/index.js` or the orchestrator.

## Session log 2026-12-04, research refinement (Claude)
Done: five finding classes, owner-review records, aggregate-only complaints, relevance and source priority, official-HN default adapter, opt-in Stack Exchange and Algolia, terms refresh, Codex handoff with a verified patch (`docs/handoffs/`). 85 of 85 tests pass. Open: T-027 live check on the Windows machine, T-028 wiring (Codex/Dotty), B-021 terms. Nothing activated or exposed.

## Session log 2026-12-04, unified release candidate (Codex)

Reviewed Claude's source diagnostics and worker merge, Dotty's scheduled acceptance record and the earlier requests above. T-028 is complete under the secured research opt-in, and Dotty's persistent test execution and controlled scheduler acceptance are integrated. The old wiring patch is historical. The KY review requests and production operation gates are tracked in [the release-candidate report](docs/reviews/2026-12-04-unified-release-candidate.md).
