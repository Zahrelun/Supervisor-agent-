# Dec 8: Offline SQLite stale-backup recovery drill

**Decision:** Normal process restart is verified, but do not start a write-capable runner on a restored ledger. The queue preserved stable task IDs, yet the original Make reservation can exist only after the snapshot. This is a different failure mode from same-ledger restart.

## Reproduce
Harness commit `7139c074360e259b8e3e722b9c407a7e5b8e59b8` on `dotty/persistent-execution`. The tested source checkout was the clean detached unified revision `e4cae2a2125ce6cb67b28e43f34a1661d43d5fac`. At test time `codex/integration-qa` resolved to `5f88f1085bc57508979bd8f0deeba148282a2db1`, which changes only TEST_RESULTS.md from the tested source. Linux, Node 24.22.3 built-in SQLite backup API, Git, fresh OS temporary directory with no provider credentials or API calls.

```sh
# Run from the Dotty checkout; point at a separate clean checkout of the pinned integration revision.
node scripts/demo-sqlite-restore-offline.mjs "$pinned_checkout"
# From the pinned integration checkout:
node --test --test-isolation=none
```

## Actual results
2026-12-08 UTC: run 15:06:21.159–15:06:22.540; snapshot completed 15:06:21.831; mock provider result 15:06:21.852; copies ready 15:06:21.856. SQLite integrity and foreign-key checks passed on the backup and both restored copies. Regression: **141/141**, zero failures or skips.

| Case | Stable synthetic task ID | Observed result |
| --- | --- | --- |
| Completed before backup | DOTTY-09510363-4976-4127-b20e-2d489a1fab0a | Duplicate returned original ID and one lifetime attempt; no repeat execution. |
| Safe renewal fixture queued at backup | DOTTY-8b3a26c3-c474-4814-b7d6-8625efb450ee | One attempt with 3/3 worker checks after restore (15:06:22.062–15:06:22.066); zero work on second drain. |
| Mock delivery completed after backup | DOTTY-d459ae8c-09b4-4cd7-b5b1-b5ef5341b7df | Original queue task survived. Restored outbox had no reservation; read-only reconciliation returned `Needs Manual Review / NO_PENDING_RESERVATION`. Fake execution `f2000000000040008000000000000002` remained in independent evidence. With the original reservation as a positive control, exact evidence correlated; incomplete history and missing Sheets row both held. |

**No restored-copy dispatch was performed: zero second mock provider actions and zero real outbound calls.** One intentionally isolated diagnostic copy accepted a new local reservation for the already-completed key. This proves the raw outbox has no restore-time fence; it does not prove an external duplicate occurred. The manual hold above is the reconciliation decision enforced by the test procedure, not a persistent production dispatch interlock.

## Handoff to Codex
Make the restore hold durable independently of the restored SQLite snapshot before approving external writes from a recovered host. On restore, default to reconciliation-only. Reconcile by exact key and original verified provider execution plus destination identities. Missing, incomplete or conflicting evidence must keep dispatch locked pending review. Do not treat recreating a local reservation, rerunning Make, or matching a timestamp alone as reconciliation. Extend combined acceptance to prove raw dispatch is denied after stale restore, then verify the owner Windows host separately. No workflow activation, reboot, scheduler modification, or live provider reconciliation occurred in this drill.

References: [Windows fixture guide](https://github.com/Zahrelun/Supervisor-agent-/blob/fd89d538923e22ccdabdbbe44f7dc2e87852b45c/docs/reviews/2026-12-06-dotty-windows-acceptance.md) · [Dec 7 unattended two-assignment Make proof](https://github.com/Zahrelun/Supervisor-agent-/blob/447d797190614c68d3f0acc257fe5e565f3cfc98/docs/reviews/2026-12-07-dotty-unattended-make-batch.md). These are distinct from owner-host reboot, backup/restore, and approved production intake.
