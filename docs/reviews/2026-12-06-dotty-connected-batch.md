# Unattended connected two-assignment fixture

December 6, 2026. This is a controlled scheduled Notion → Supervisor queue → Google Sheets + Notion test, not Make batch acceptance or a production deployment.

- The recurring wake staged two synthetic Notion records at 15:03:55 UTC in Received with attempts 0, and precreated an isolated, empty two-row output range. The independent one-off was scheduled for 15:08:00 UTC. Scheduler metadata recorded a wake at 15:06:05.879390 UTC, so the runner performed preflight only and explicitly waited until 15:08:00 UTC to execute. No user prompt was needed after staging.
- Both distinct assignments passed 3/3 checks on the first attempt. One durable reservation was recorded at 2026-12-06T15:08:05.595Z. One fixed-range Google Sheets batch updated two rows, not an append. A separate read verified all 18 literal cells; the receipt was acknowledged at 2026-12-06T15:08:19.667Z.
- Both original Notion records were updated in place and independently read back; the local queue recorded their canonical receipts, event sequences 6 and 10. There were no extra Notion rows and no Make execution.
- Reopening the same ledger from fresh processes yielded 2 duplicate intakes with the same task IDs, 0 repeated executions, and a denied Sheet write reservation. Final read at 15:08:46 UTC confirmed exactly 2 result rows and 2 original completed Notion pages. This is a connected batch orchestrated by the scheduled Dot using direct connectors, not an always-on host, public listener, or autonomous Make dispatcher.
- No live payments, communications, drafts, publishing, Windows host changes, or legacy Lead Finder edits. Private provider identifiers are intentionally omitted; canonical page and tab references are in the shared private Task Log.

```json
[
  {
    "fixture": "Lead Classifier",
    "key": "DOTTY-SUN-BATCH-LEAD-001",
    "taskId": "DOTTY-e43bce8b-4bf2-4d57-9252-52930d9e7864",
    "worker": "Lead Classifier",
    "status": "Completed",
    "attempts": 1,
    "checks": 3,
    "startedAt": "2026-12-06T15:08:00.324Z",
    "finishedAt": "2026-12-06T15:08:00.331Z"
  },
  {
    "fixture": "Renewal",
    "key": "DOTTY-SUN-BATCH-RENEWAL-001",
    "taskId": "DOTTY-82748227-ce3b-44a7-b42b-9c88e208b2cf",
    "worker": "Renewal",
    "status": "Completed",
    "attempts": 1,
    "checks": 3,
    "startedAt": "2026-12-06T15:08:00.336Z",
    "finishedAt": "2026-12-06T15:08:00.345Z"
  }
]
```

## Exact commands and environment

Linux, Git, Bash, Node 24.22.3 and built-in SQLite; no install or provider keys in shell. Tested `codex/integration-qa` at `e4cae2a2125ce6cb67b28e43f34a1661d43d5fac`. The authorized adapter supplied connector access; the shell never contacted providers. Use an absolute ledger path, private mode 0600, and never replace a prior ledger for an existing destination.

```sh
git checkout --detach e4cae2a2125ce6cb67b28e43f34a1661d43d5fac
node --version
node scripts/run-persistent-queue.mjs enqueue "$db" "$(cat "$fixtures")"
node scripts/run-persistent-queue.mjs work "$db" '{"limit":20}'
node "$gate" reserve "$db" DOTTY-DEC06-BATCH-001 "$private_target" "$rows"
# Only with a newly granted reservation and fresh blank read: send one fixed-range update.
# Independently read the exact 2×9 cells; save the provider values if and only if they match.
node "$gate" ack "$db" DOTTY-DEC06-BATCH-001 "$private_target" "$provider_readback"
node scripts/run-persistent-queue.mjs projection "$db" "$projection_request"
node scripts/run-persistent-queue.mjs ack-notion "$db" "$verified_notion_receipt"
node scripts/run-persistent-queue.mjs enqueue "$db" "$(cat "$fixtures")"
node scripts/run-persistent-queue.mjs work "$db" '{"limit":20}'
node "$gate" reserve "$db" DOTTY-DEC06-BATCH-001 "$private_target" "$rows"
```

Fixtures: `lead` with `{"fields":{"message":"LIHEAP denied me over missing documentation (synthetic case)"}}` and `renewal_check` with `{}`, each `testRun:true`, keys shown above. These are test routes, not actions on a mailbox or CRM. The one-shot SQLite gate reserves both the batch key and target under UNIQUE constraints before any write and binds SHA-256 of exact ordered values. Reconciliation only acknowledges a matching readback; an existing claim with missing/conflicting evidence cannot authorize retry. Do not run these completed keys again.