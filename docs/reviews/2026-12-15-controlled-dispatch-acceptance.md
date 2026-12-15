# Controlled dispatch acceptance

The shipped fixture queue and independent SQLite store are the baseline. Use synthetic keys, a new ledger and mock providers by default. Hold, ambiguous receipts and stale restore remain deny-by-default. The acceptance branch adds a test proving that a hold blocks subsequent writes while an earlier provider response is still pending, and that losing that response cannot trigger a replay.

## Approval gates

1. **Review publication:** Publish exact `2ca46da` to a new review branch only after approval. The acceptance test below is a separate local follow-up.
2. **Provider test design:** Either keep acceptance entirely local, or designate one private disposable destination and its exact account, object and permitted operation. A destination choice alone does not authorize a mutation. No credentials in source files or results. If the actual provider entry point can be invoked without the independent fence, stop before any connected test.
3. **Connected test:** Obtain separate authorization for one synthetic write and independent provider readback, including cleanup disposition. Then approve production release separately. Do not activate or merge to obtain evidence.

## Acceptance runbook

| Case | Procedure | Required evidence |
| --- | --- | --- |
| Positive control | In a fresh enrolled fixture, bind one synthetic key and exact destination, dispatch once and record the receipt. | One provider invocation, matching canonical receipt and preserved task ID. |
| Negative control | Omit the store, point at another ledger or propose a different destination. Attempt the relevant path from a new process. | Zero additional provider effects. |
| In-flight hold | Start one mock update and withhold its response. Set the independent hold and attempt a newer write. Drop the first acknowledgement. | New write blocked, first outcome classified uncertain, replay blocked. An already-started invocation is explicitly accounted for. |
| Stale restore | Quiesce dispatch, set the hold and restore the task ledger only while retaining independent storage. Read provider evidence using the exact original task, destination and receipt. | Known and fresh keys blocked until an approved recovery procedure. No resend on missing or conflicting evidence. |
| Scheduled restart and rollback | Repeat the fixture restart only in the approved isolated scope. After the run, verify the test task is disabled and saved Make routes remain inactive. | Zero repeated provider effects, exit result and reviewed durable state. |

For a connected test the remaining implementation gates are the actual provider-side entry point enforcing the same independent hold, removal or restriction of alternate invoke paths, and an operator-approved reconciliation and hold-release procedure. A repository-local fence cannot enforce rules inside separately saved Make scenarios. These remain production blockers.
