# T-012 controlled acceptance runner

This is an explicit test-only path; it does not change the existing HTTP server, workers, or production triggers. Use Node 24 (the fixture uses the built-in SQLite module). Run `npm test` and `bash scripts/check-no-secrets.sh`. The existing 37 tests, original five fixture tests, and five new recovery/delivery tests passed at implementation.

`scripts/run-controlled-assignment.mjs` accepts a single JSON argument. Pass `dbPath` (a durable file, outside the checkout), `key`, `testRun: true`, and an operation. A trusted caller holding existing connector access owns the remote steps:

1. Call `run` to route and verify the local, side-effect-free fixture. Either use the default success mode or choose an explicit failure fixture. An expired local lease permits recovery only for this fixture; an existing active owner cannot be displaced. Attempts persist and stay capped at three.
2. Call `reserve`. **Only** when allowed, call the returned controlled Make scenario with `task_id` set to the same key. Do not call provider auto-retry or Make replay. If the call outcome is lost, inspect the provider and log for evidence; do not reserve a new execution for the same task.
3. Call `receipt` with the real Make execution ID as soon as it is available. Recovery with an existing receipt is read-only until independent evidence confirms the result.
4. Confirm the Make run result, the unique corresponding Notion test row, and the Sheets row with the same task and page ID. Update the existing Notion row by ID with evidence, not a second row. After reading it back, call `verify` with the verified evidence (scenarioId, taskId, executionId, executedAt, notionId, sheetRow, status).
5. An unresolved outcome requires manual review; a fresh reservation remains blocked. Never delete or reset the ledger to bypass this protection.

These guards apply to callers using the same durable ledger, not direct Make runs or replacement databases. Always-on intake, production authorization, provider automation, and external crash recovery remain separate gates. No customer actions or credentials are needed for the fixture.
