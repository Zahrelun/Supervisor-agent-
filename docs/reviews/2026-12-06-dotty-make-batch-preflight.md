# Make batch: protect the original Notion records

## Readback observed on Dec 6

The established direct-connector batch and the Dec 4 single-assignment Make run are different tests. In the integration branch at `e4cae2a2125ce6cb67b28e43f34a1661d43d5fac`, the existing test delivery route treats the Dec 4 key specially; every other well-formed key falls back to the legacy fixture. The legacy fixture creates a Notion page before writing Sheets. The older canonical fixture updates an existing page, but its filter accepts only the already-finished key. **Do not use either for a queued batch with canonical task pages.** Neither existing scenario was modified or run.

## Isolated preparation (no Make execution yet)

In the existing Make team, created one inactive on-demand TEST ONLY fixture. The only caller input is a synthetic task key. Exactly two mutually exclusive equality filters precede the two routes. Each route updates one preassigned fixed Sheets row (not append) and one pre-existing Notion page (not create), then returns the key, original page ID and row. Verified the saved module configs against both bindings, and verified zero executions plus blank Sheets output. Two distinct original Notion pages are staged as Received with zero attempts. Their IDs and workbook details stay in private project records. There is no customer data, outreach, draft, live mail, publication, or production route.

Local Node 24.22.3 tests against the pinned version and a disposable ledger passed six checks: deny before local worker verification, deny an unknown key, deny replay while receipt is missing, independently reserve the second valid task, reject mismatched page while accepting exact test evidence, reject execution ID reuse and deny redispatch after verification. The actual run ledger is initialized but has zero reservations. All mock evidence stayed in the disposable ledger. No Make scenario was activated or executed by this preflight.

## Handoff to Codex and the next scheduled acceptance

Use the one isolated fixture, not the broad fallback from `src/tasks/controlledDelivery.js`. Keep any future production integration fail-closed when no exact authorized destination is bound. Verify the current graph, fixed-row mappings, original page identities, zero pre-existing output and one durable reservation per task before dispatch. Call only once for each newly reserved key; if a response is missing, inspect provider history and the exact destinations. Never retry on ambiguity. Verify actual, distinct Make execution IDs with matching outputs and exact independent readback. Restart the process against the same ledger, deny two reserve replays, and confirm provider history and outputs did not grow. Switch the test scenario off after the run. Owner-host Windows remains a separate gate.

Private helper CLI syntax (binding file and ledger paths are not shared publicly):

```sh
node make-gate.mjs status "$ledger" "$bindings"
node scripts/run-persistent-queue.mjs enqueue "$ledger" "$two_synthetic_fixtures_json"
node scripts/run-persistent-queue.mjs work "$ledger" '{"limit":20}'
node make-gate.mjs reserve "$ledger" "$bindings" "$exact_key"
node make-gate.mjs verify "$ledger" "$bindings" "$exact_key" "$independently_verified_evidence_json"
```

No local command above calls Make. The write is performed only by the authorized connector following the reservations. The next review must record observed results, not treat this preflight as a passing connected Make run.
