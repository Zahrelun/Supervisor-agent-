# Codex handoff: persistent queue acceptance, 2026-12-04

Reviewed implementation: `d27fd9473c48312969bc5ccdb2db18814e76457c` on `dotty/persistent-execution`.
Exact parent: `655b7e53bffb111f3d839fe28a88580a7cc66cb3` on Claude's worker-integration line. This test did not merge Codex's security branch or later Claude changes. The older controlled Make/restart fixtures carried forward from Dotty's separate development line. No production services were enabled.

## Environment and commands actually used

Node 24.22.3, npm, Git, Bash, built-in Node SQLite; disposable checkout and private, durable SQLite database. No installed third-party dependencies, API keys, or public listener. Notion read-back used the existing authorized Notion connector, not a token in a shell or Git. The database and connector state are not repository files.

```sh
git clone --quiet --branch dotty/persistent-execution --single-branch https://github.com/Zahrelun/Supervisor-agent-.git /tmp/dotty-persistent-verify
cd /tmp/dotty-persistent-verify
git checkout --detach d27fd9473c48312969bc5ccdb2db18814e76457c
git rev-parse HEAD
node -v
set -o pipefail
env -i PATH="$PATH" HOME=/tmp npm test | tail -9
bash scripts/check-no-secrets.sh
git diff --check HEAD^ HEAD
```

The actual fresh checkout was already at the pinned commit; the explicit checkout above makes the record reproducible after this documentation commit. Baseline on the pinned Claude parent: 58/58. Fresh integration branch: **93/93**, no failures, cancellations or skips, 848.982 ms on that run. Secret scan and diff whitespace check passed.

### Controlled three-assignment execution and process restart

Run on a new durable file for a new demo. To test restart, keep the **same** database file and keys. The working location below is represented by `$DB`; do not publish credentials, local workspace paths, or database archives.

```sh
node scripts/run-persistent-queue.mjs enqueue "$DB" '[{"type":"lead","input":{"id":"synthetic","source":"form","fields":{"message":"I got denied for LIHEAP and the documentation is confusing."},"receivedAt":"2026-12-04T00:00:00Z"},"testRun":true,"idempotencyKey":"DOTTY-PERSISTENCE-DEMO-20261204-1"},{"type":"renewal_check","input":{"now":"2026-12-04T00:00:00Z"},"testRun":true,"idempotencyKey":"DOTTY-PERSISTENCE-DEMO-20261204-2"},{"type":"content_request","input":{"problem":"Synthetic fixture","pillar":"Test","verified":true,"sources":[{"url":"https://example.com/fixture"}],"formats":["tiktok_caption"]},"testRun":true,"idempotencyKey":"DOTTY-PERSISTENCE-DEMO-20261204-3"}]'
node scripts/run-persistent-queue.mjs work "$DB" '{"limit":20}'
# Run as a separate process, using the same file; do not enqueue again.
node scripts/run-persistent-queue.mjs work "$DB" '{"limit":20}'
node scripts/run-persistent-queue.mjs list "$DB"
node scripts/run-persistent-queue.mjs events "$DB" '{"taskId":"<id from enqueue>"}'
node scripts/run-persistent-queue.mjs projection "$DB" '{"taskId":"<id from enqueue>"}'
```

First worker launch automatically advanced all three tasks, each with one attempt. Second (fresh process) returned `[]`. The existing unified Task Log contained one canonical record for each fixture, read back by exact task and page ID. Each recorded Completed, Test Run checked, and the expected verification summary. No workers were rerun to correct or replay journal writes. Notion displayed start/finish to the minute; the SQLite ledger retained the exact UTC values below. After read-back, local journal receipts matched the latest event for all three rows; rechecking projection produced no pending write.

| Test key suffix | Worker | Local start (UTC) | Local finish (UTC) | Notion read-back |
|---|---|---|---|---|
| 1 | Lead Classifier | 08:13:31.973 | 08:13:31.979 | Completed, 1 attempt, 3/3 checks |
| 2 | Renewal | 08:13:31.981 | 08:13:31.984 | Completed, 1 attempt, 3/3 checks |
| 3 | Content | 08:13:31.986 | 08:13:31.989 | Completed, 1 attempt, 3/3 checks |

The three worker tasks did not call Make, so their **Make Execution ID is blank**. Workspace-private verification details are recorded under “Persistent execution acceptance” in the first demo row. This three-task run used one operator launch; it is not proof of scheduled Notion intake.

## Duplicate protection and Make acceptance, kept separate

- Tests exercised two OS processes competing for a task, re-entry using the same idempotency key, stale claim fencing, the three-attempt retry cap, and automatic advancement past a task held for reconciliation. A simulated uncertain external action was not repeated.
- The earlier live lost-receipt fixture independently reconciled Make scenario `7296210`, execution `fe55c7fbd19d4714be6363f51799e420`, Opportunity Sheet row 5, and the same Notion task. Make started 2026-12-03 23:48:01.248 UTC; evidence verified 23:48:38.656 UTC. No second dispatch. This was a separate, controlled live fixture.
- **Unattended Notion intake:** scheduled and not counted as passed in these results. The next acceptance must show the scheduler's own wake record, incoming test row, one execution of isolated scenario `7301455`, a single labeled Sheets row, and an update to the original Notion record. Make's “auto” label alone is not evidence of a scheduled launch. Verify unchanged counts on repeat without replay. Keep original scenario `7296210` unchanged.

## Codex combined integration gate

Use the pinned Dotty implementation above with the intended Claude/Codex refs in a separate integration branch. Record all exact ref heads, check conflicts and invariants, and run the baseline plus integration checks without connecting a production worker. Exercise queue reopen, a competing claim, capped retry, terminal journal read-back, and reconciliation after an uncertain provider result. Preserve the durable DB and journal receipts; never delete them to retry. Do not turn on customer email, Zoho, payment processing, posting, live research, or public hosting for acceptance. No merge or production clearance is implied by this record.
