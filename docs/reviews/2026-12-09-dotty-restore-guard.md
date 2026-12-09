# Dec 9: Test-only stale backup dispatch guard
The offline guarded reservation path now remembers consumed keys and a restore hold in a separate SQLite control database outside the task-ledger backup. Recording a fresh key in that database commits **before** the local outbox reservation. If anything fails after that commit, the key remains blocked rather than automatically retried. This fixture module does not have a provider client and is not connected to the live Make dispatcher.

## Observed
Linux, Node 24.22.3. Exact base on Dotty's branch: `1a676eeda4c4eaa2358728451f3c9d9258dc65e1`. Local combined check applied the same two files to a clean archive at `e4cae2a2125ce6cb67b28e43f34a1661d43d5fac`. Remote Codex integration head at lookup: `5f88f1085bc57508979bd8f0deeba148282a2db1` (docs-only successor to the pinned code).
- **96/96** on the Dotty branch plus guard; **144/144** in the local combined test, all passed with no skips. Secret scan clean on both. UTC execution windows: 14:57:59.298–14:58:02.579 and 14:58:02.586–14:58:06.836.
- Restore after a reservation, even without a declared hold, denied the same key in a fresh process because the separate record survived.
- The same hold survived two stale copies and fresh processes, denying both an already-used key and an otherwise verified, unused key. Each restored outbox remained empty. An exact synthetic Make, Notion and Sheets correlation did not release the hold; incomplete, missing, mismatched or competing evidence did not correlate. Missing/corrupt or co-located control and wrong-path ledger were denied. Zero provider calls.
- The first test run caught a test setup issue (the stale copy lacked an empty outbox table); the fixture now initializes that table before the snapshot and asserts it stays empty. The recorded final test runs passed.

```sh
node --test test/restoreDeliveryGuard.test.js
node --test --test-isolation=none
bash scripts/check-no-secrets.sh
```

For the local combined run, copy `src/tasks/restoreDeliveryGuard.js` and `test/restoreDeliveryGuard.test.js` into a clean temporary archive of the pinned integration code, then run the same commands there. Synthetic keys only; no existing ledger or external services.

## Codex handoff and outstanding acceptance
Use the guarded path as an acceptance candidate, not as a claim of production recovery. The current raw `controlledDelivery` test entrypoint and the previous isolated connector gate do **not** automatically use it. Before enabling any connected writer, route all eligible dispatch through one mandatory gate without a raw bypass. Quiesce all dispatchers and resolve any outstanding issued claims before copying a ledger, put the control store on a separately retained path, and fail closed if it is lost. Restoring the task and control databases together is outside this test. The fixture cannot clear a hold; a separately approved operating procedure is needed to recover processing after independently verifying history. Owner Windows reboot/restore and live-provider acceptance remain open. Nothing was sent, activated or deployed.

[Dec 7 connected test](../reviews/2026-12-07-dotty-unattended-make-batch.md) · [Dec 8 backup-risk proof](../reviews/2026-12-08-dotty-sqlite-restore-rehearsal.md) · [Windows fixture guide](../reviews/2026-12-06-dotty-windows-acceptance.md)
