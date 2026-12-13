# Dec 13: Local outbox failure must not allow replay

A new offline fixture aborts the local outbox insert after the independent reservation has committed. An actual child-process CLI call denied reservation, the local outbox stayed empty, and an independent read confirmed the exact key and destination had been retained. With the injected failure removed, another fresh process still refused that key; a different synthetic assignment could reserve normally. This tests the gap between the two writes, not a provider failure. There were zero external actions, no Make execution ID, and no production or host configuration changes.

Linux, Node 24.24.0:
- Dotty base `612ab48de881e531d7304cd1707739698a9e6889` plus the one test: 5/5 targeted, 99/99 full, 0 skipped; 15:03:29.141–15:03:39.339 UTC.
- Clean temporary overlay on Codex pin `5f88f1085bc57508979bd8f0deeba148282a2db1`, using the six files and fixture patch from [the Dec 10 procedure](2026-12-10-dotty-mandatory-restore-reservation.md), with the current `test/restoreDeliveryGuard.test.js`: 5/5 targeted, 147/147 full, 0 skipped; 15:03:39.346–15:03:54.807 UTC. Both secret scans passed. This does not establish a remote Codex merge, CI result, or owner-host acceptance.

```sh
node --test test/restoreDeliveryGuard.test.js
node --test --test-isolation=none
bash scripts/check-no-secrets.sh
```
