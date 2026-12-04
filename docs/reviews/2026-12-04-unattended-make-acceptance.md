# Scheduled unattended Notion-to-Make acceptance — December 4, 2026

**Passed for one allowlisted test assignment.** Background scheduling, not Make's "auto" label, proves the launch did not require a manual prompt at execution time. This is not production deployment, general unattended throughput, or combined Codex branch acceptance.

| Evidence | Observed |
|---|---|
| Assignment | `DOTTY-T012-NOTION-INTAKE-001`, pre-existing canonical Task Log row, Received with zero attempts |
| Scheduler | One-off scheduled for 08:29:00 UTC, recorded wake at 2026-12-04T08:30:59.650303+00:00; no prompt at wake time |
| Runner checkout | `5f6cebafeb0570e19732d20690de7a0640445a03` on `dotty/persistent-execution`; code under test `d27fd9473c48312969bc5ccdb2db18814e76457c` |
| Local worker | Lead Classifier, attempt 1, started 2026-12-04T08:31:50.470Z, finished 2026-12-04T08:31:50.493Z, fixture evidence verified |
| Durable reservation | 2026-12-04T08:31:50.880Z, isolated scenario `7301455` |
| Make | `60e223c30c1d4797ab6eb5ae06248943`, success; started 2026-12-04T08:31:59.252Z; 784 ms; 2 operations |
| Sheets | One labeled matching row, Opportunities row 6 |
| Notion | One exact task ID in the existing Task Log view; Make returned and updated its original page ID; independent read-back Completed, attempts 1, exact Make execution ID |
| Final local verification | 2026-12-04T08:32:25.433Z; repeated reservation from a fresh process denied; Make history still one execution, test scenario inactive |

## Reproduction shape and safeguards

On the private existing SQLite database, using the same `dbPath` and task ID:

```sh
node scripts/run-controlled-assignment.mjs '{"dbPath":"<durable database>","key":"DOTTY-T012-NOTION-INTAKE-001","testRun":true,"operation":"run"}'
node scripts/run-controlled-assignment.mjs '{"dbPath":"<durable database>","key":"DOTTY-T012-NOTION-INTAKE-001","testRun":true,"operation":"reserve"}'
# Only the accepted first reservation's recorded test scenario may be called.
# On a resumption, reconcile history, never replay Make.
```

The scheduled runner invoked the isolated on-demand scenario with just the allowlisted task ID. It wrote the execution receipt locally before verifying the scenario history, worksheet and existing page in independent reads. The original Make fixture and production workflows were unchanged. The 9 a.m. Central development schedule remains active. A later scheduled repeat check should compare counts read-only; no replay of this fixture.

See the [93-test Codex handoff](2026-12-04-persistent-execution-acceptance.md) for the independent queue/restart demonstration and combined integration gate.
