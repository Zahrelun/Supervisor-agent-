# Dec 7: scheduled Make batch acceptance (test only)

## Result

The 09:00 Central (15:00 UTC) daily wake began at 15:02:01.875 UTC. No new owner prompts were needed. It read two pre-existing synthetic Notion assignments, enqueued both in SQLite, ran one queue drain, then called the same isolated Make scenario once per verified task. Make history recorded two successful executions, each running only its own Google Sheets fixed-row update, Notion original-page update and ReturnData. Independently verified two exact Sheet rows and two original Notion pages; no extra task pages and no appended rows. Both Notion records have status Completed, one attempt, unchanged intake/idempotency key, the actual distinct Make execution IDs and verification evidence. Private provider and destination IDs remain in the Supervisor Task Log rather than this public repository.

| Fixture worker | Local claim / finish (UTC) | Worker checks | Make started (UTC) | Outcome independently verified (UTC) |
| --- | --- | --- | --- | --- |
| Lead Classifier | 15:02:44.180 / 15:02:44.187 | 3/3, one attempt | 15:04:28.863 | 15:04:44.208; row 2 |
| Renewal | 15:02:44.191 / 15:02:44.197 | 3/3, one attempt | 15:05:42.313 | 15:06:03.291; row 3 |

Initially Make returned pending for Lead. A parallel inspection temporarily returned INVALID_ARGUMENT while the execution was materializing. The scenario was turned off; the exact execution ID was then reconciled read-only against final Make output, an independent Sheets read, and Notion. No resend. The separate Renewal route was enabled only after verifying the first run and the second route's blank fixed row, unchanged config and untouched canonical record. A URL-style Notion fetch can echo the URL as the response ID; canonical page identity was verified from the target and its properties before dispatch. The fixture is now inactive with exactly two successful executions and no incomplete executions. No legacy or production scenarios were run or changed.

## Reproducibility and restart

Linux, Node v24.22.3 with built-in SQLite, pinned integration checkout `e4cae2a2125ce6cb67b28e43f34a1661d43d5fac`. Requires the isolated on-demand fixture, owner-only Sheets, original Notion records and a durable private bindings file and ledger. Do not run these keys again or substitute the older generic Make fallback.

```sh
# Read-only preflight; use the same existing private ledger throughout.
node make-gate.mjs status "$ledger" "$bindings"
# From the pinned repo; fixtures are [{testRun:true,type,idempotencyKey,input}, ...].
node scripts/run-persistent-queue.mjs enqueue "$ledger" "$fixtures"
node scripts/run-persistent-queue.mjs work "$ledger" '{"limit":20}'
# After the worker checks and provider preconditions pass, one fresh reservation per exact key.
node make-gate.mjs reserve "$ledger" "$bindings" "$key"
# Provider call is via the Make connector: only inputs {task_id: exact key}.
# Commit the receipt only after independent exact readback and final Make status.
node make-gate.mjs verify "$ledger" "$bindings" "$key" "$evidence"
```

Restart test used fresh CLI processes with the same ledger, repeated enqueue and work above plus reserve for each exact key: two duplicate receipts with the original durable task IDs, zero queued work, two denied reservations. No Make replay was invoked. Post-restart readback still showed exactly two successful provider executions, two fixed rows and one canonical page per key.

## Codex handoff and limits

This complements the prior Dotty 93/93 implementation at `d27fd9473c48312969bc5ccdb2db18814e76457c`, the handoff at `5f6cebafeb0570e19732d20690de7a0640445a03`, the Dec 5 concurrency/recovery evidence at `335aa85ceafada23c83e351dbcf4dc1378f2c984`, and the preflight at `ae669575f7cdc530a25f7e9e42d9c7ef48a3fd31`. The 93-test suite was not rerun in this connected test. This verifies a scheduled Dot test with two fixed bindings, not generalized production intake or the owner's Windows host. The owner-host reboot and backup/restore drill, operating setup, and approval of production intake boundaries remain separate. No default-branch merge, public deployment, outbound messaging, real renewal, or payment occurred.
