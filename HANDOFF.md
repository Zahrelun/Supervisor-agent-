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
