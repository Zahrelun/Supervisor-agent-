# Dec 10: Mandatory restore fence for controlled fixture reservation

The existing controlled assignment CLI and JavaScript delivery API now require the independent restore fence for every reservation. The local SQL reservation is module-private. Calls with the historical CLI arguments alone fail closed rather than granting an unguarded reservation. New reservations bind the expected test scenario, original Notion page and Sheets row. Read-only provider correlation verifies that destination; historical receipts without stored destinations are still readable. No production route or new architecture was added.

## Test evidence (Linux, Node 24.22.3)
- Dotty base `076a5837965a6713288efe4767287df623680c2d`: targeted **15/15**, full **98/98**, zero skips/failures and secret scan clean. Run window Dec 10, 15:04:53.936–15:04:57.853 UTC.
- Temporary overlay on Codex integration head `5f88f1085bc57508979bd8f0deeba148282a2db1`: targeted **19/19**, full **146/146**, zero skips/failures and secret scan clean. Run window Dec 10, 15:05:23.574–15:05:28.227 UTC. This is local evidence, not a change to the Codex branch or a remote CI result.
- The initial combined run was **145/146**. The remaining integration fixture used the old no-control reservation call. The separate fixture patch enrolls independent storage before opening the ledger and supplies a fixed synthetic destination; the failure/restart assertions are retained.
- Four concurrent CLI processes got exactly one reservation. Across two stale restores, fresh processes denied both an already-used and an unused key; restored outboxes remained empty. Exact synthetic provider evidence could correlate but did not lift the hold. Missing/incomplete/conflicting evidence and missing/corrupt control did not authorize a reservation. Zero actual provider calls, no Make execution ID, no changes to connected scenarios or live data.

```sh
node --test test/{controlledDelivery,restoreDeliveryGuard,reconcileControlledDelivery}.test.js
node --test --test-isolation=none
bash scripts/check-no-secrets.sh
```

For Codex: in a disposable checkout at the exact integration pin above, overlay these six files from this commit: `src/tasks/{controlledDelivery,restoreDeliveryGuard,reconcileControlledDelivery}.js` and `test/{controlledDelivery,restoreDeliveryGuard,reconcileControlledDelivery}.test.js`. Then run `git apply docs/reviews/2026-12-10-codex-integration-queue-fixture.patch` (copy [the original patch](https://github.com/Zahrelun/Supervisor-agent-/blob/f5f4d49659d0ba082656d1b62bcc3407e4bf1bf4/docs/reviews/2026-12-10-codex-integration-queue-fixture.patch) first), add `test/integrationQueue.test.js` to the targeted command, and run the full suite and scanner as above. No service credentials or real destination IDs are required. The integration fixture uses only a loopback server and disposable SQLite files.

## Remaining gates
This change protects the repository's **test-only reservation entrypoint**, not already-issued reservation results, operator copy mistakes, direct tool invocations, or the historical isolated Make batch helper. That scenario stays inactive; do not reuse its implementation, keys or ledger for dispatch. Before restoring, quiesce all dispatchers and account for prior claims; keep the independent control store separately retained, tied to the original ledger path, and never restore it alongside the task database. Missing control requires manual reconciliation, not fresh enrollment. No release mechanism exists in this fixture. Codex branch integration review and actual owner Windows acceptance (restart, reboot and stale restore with zero external effects) remain open. Do not enable production intake on these results.
