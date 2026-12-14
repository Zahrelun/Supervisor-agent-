# Dec 14 test-only Lead Finder qualification check

Tested `codex/integration-qa` at `5f88f1085bc57508979bd8f0deeba148282a2db1` using Linux Node 24.24.0 and a new disposable SQLite file. No network calls were made by the fixture runner. No Make, email draft/send, payment, production writes or deployment.

- Source trace: `src/index.js` routes authenticated form inputs to `handleLead`, which uses in-memory services and can prepare a draft. Do not use this route for a review-only pilot. `runIntelligenceScan` fetches research and logs findings; the traced path does not enqueue a lead. The test-only CLI uses `src/execution/testRoutes.js`: supplied lead inputs go directly to the classifier and no email or delivery route is available. These paths do not establish autonomous organizational lead intake.
- Two test inputs shared housing-case text that matched the same catalog product. One carried program-fit context only; the other carried an explicitly synthetic dated organizational license request in structured metadata. Both classified identically, with the same nested email recommendation and no purchase-evidence disposition. **No contact was drafted or sent.** A queue status of Completed means classification ran, not that the organization is a buyer, ready to contact, or eligible for purchase.
- 2/2 processed, one attempt each, 3/3 built-in worker checks each; 2/2 duplicate intakes retained the same IDs and a fresh process ran 0 jobs. The underlying queue suite also passed 11/11. Fixture execution window: 2026-12-14T15:03:29.061Z–15:03:29.595Z. An initial relative database path was rejected before intake; an absolute path resolved it.

Commands (use a new absolute database and two `testRun: true` lead fixtures; repeat intake/work in fresh processes):
```sh
node scripts/run-persistent-queue.mjs enqueue "$DB" "$(cat cases.json)"
node scripts/run-persistent-queue.mjs work "$DB" '{"limit":2}'
node scripts/run-persistent-queue.mjs enqueue "$DB" "$(cat cases.json)"
node scripts/run-persistent-queue.mjs work "$DB" '{"limit":2}'
node --test test/persistentExecutionQueue.test.js
```

Next: keep the classifier contract unchanged. Prove a separate review-only qualification step that keeps program fit separate from a source-backed dated request; a synthetic request can prove the test distinction but cannot qualify a real buyer. No prospect discovery or connected run is claimed here.
