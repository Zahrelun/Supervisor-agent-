# Persistent Supervisor execution (controlled only)

Base: Claude worker integration commit `655b7e53bffb111f3d839fe28a88580a7cc66cb3`. This branch carries the previous controlled Make and restart fixtures plus the new persistent queue. It does not modify any worker, HTTP route, CI or production integration. Codex owns the combined security/integration pass.

**Runtime:** Node 24 for the built-in SQLite module. Use an absolute database path in a durable, restricted directory outside the checkout. Keep the original database across restarts; a new database cannot protect against prior actions.

- `src/execution/queue.js` accepts explicit idempotency keys, generates stable task IDs and records Received/Routed/In Progress/Verified/Completed or a failure outcome. SQLite transactions serialize intake and claims across processes. A lease token fences stale results; safe work can be reclaimed, up to three attempts. Work that might have an external result is held for manual reconciliation, never automatically attempted again. Pure worker timeouts back off. Only verified result envelopes with the same task ID, type and worker reach Completed.
- `src/execution/testRoutes.js` calls the existing worker contract. All routes are explicitly test-only; lead, renewal report, content draft and supplied-fixture intelligence are allowed. No fulfillment, email sending, external research or publishing. The queue does not turn worker recommendations into external actions.
- `src/execution/notionJournal.js` and `publishTaskLog.js` define the existing Task Log projection and one-shot create claim. Run one trusted publisher per database, with injected connector access. After an ambiguous create, only reconcile an exact row; do not retry creation. Writes use the canonical page once known. Missing/incomplete lookups or conflicting page bindings stop projection without rerunning any worker. The Notion connector can store display timestamps at minute precision; the execution ledger keeps exact timestamps.
- Queue events and per-task projections are local, durable records. `Make Execution ID` stays blank when Make was not called. Existing separate Make fixture scripts preserve Make execution receipts and verify Notion/Sheets evidence. Do not attach invented IDs.

### Local controlled run

1. `node scripts/run-persistent-queue.mjs enqueue /absolute/private/queue.sqlite '<JSON array of fixture assignments>'`. Each object includes `testRun:true`, `type`, a worker-specific `input` and unique `idempotencyKey`.
2. `node scripts/run-persistent-queue.mjs work /absolute/private/queue.sqlite '{"limit":20}'`. This advances all currently eligible work within the limit and waits for bounded backoffs. It stops when idle. Use the existing trusted scheduler in a background deployment; this command does not expose an always-on HTTP service.
3. Restart the process against the same file and run `work` again; already completed assignments do not execute. Inspect `list` or `events` with the stable task ID.
4. Run `npm test` and `bash scripts/check-no-secrets.sh`. Synthetic restart, process race, worker timeout/retry, exact evidence and Task Log adapter tests require no credentials.

Do not run the HTTP server or enable production routes for this demo. Cross-branch combined acceptance and production security remain separate approval gates.

### Single-launch integration demonstration

Run `node scripts/demo-unattended-queue.mjs` on Node 24. It creates a temporary
SQLite ledger, submits one synthetic Lead Classifier, Renewal and Content batch,
and starts one worker to drain it. It verifies each completion and reopens the
ledger in fresh processes to replay intake and show zero repeated executions.
The script removes the temporary directory and prints counts and verification
results. It uses no HTTP listener, provider credentials or Notion writes.

On the integration branch, the trusted CLI is the entry point for this
multi-worker test queue. The authenticated HTTP fixture endpoint continues to
exercise the original controlled Lead Classifier path. Each path keeps its own
test assignment identities. Use the persistent CLI ledger for scheduled
multi-worker operation.
