# KY implementation handoff — 2026-12-03

Owner approved unified Supervisor Task Log, retaining specialized output logs and prioritizing existing free infrastructure. This is an implementation requirement, not evidence of deployment.

## Static review
Reviewed src/index.js, src/orchestrator/orchestrator.js, src/supervisor/supervisor.js, src/integrations/notionLogger.js, package.json and DECISIONS.md. Internal POST endpoints lack authentication; Stripe verification is conditional on secret presence; auto_send contradicts D-005 draft-only policy; CRM is in-memory; logger silently skips unconfigured destinations and uses Name instead of Task for the unified schema. Health endpoint only returns ok. No durable task lifecycle or idempotency in reviewed orchestration. Original ops spec unavailable at repo root; full spec comparison and independent tests not run.

## T-011 / T-012 implementation
Use existing Notion database 424b564b-ad8d-8188-8dc2-cf70b9d26499, data source 424b564b-ad8d-8173-8363-000b83dab806. Map Task (title), Task ID, Assignment Type, Worker, Status, Attempts, Error, Started, Finished, Idempotency Key, Make Execution ID, Test Run, Result Summary. Use supported Notion API version and correct parent type. One canonical row per logical task; update by page ID. Received -> Routed -> In Progress -> Verified -> Completed; failures -> Failed or Needs Manual Review. Duplicate requests must not execute again; preserve canonical status and record duplicate event separately (Duplicate Blocked audit event). Attempts increment only on actual execution. Record sanitized error, timestamps, actual Make execution reference (never invent), and evidence. Preserve per-worker detailed logs with task correlation.
Use durable atomic unique-key claim (local SQLite or existing durable store with proven atomic claim); Notion search-then-create alone is not safe. Persist state across restart, reconcile interrupted work and failed log updates. Fail closed before external side effects when required audit persistence unavailable. Retry transient errors only with bounded backoff (proposed max 3 attempts); ambiguous external outcomes require reconciliation/manual review, not blind retries. Test runs use fixtures and no customer-facing effects. Controlled failure test must be explicitly test-only.

## Security and deployment gates
Authenticate internal endpoints; validate input schema, limit request body, return sanitized errors. Require Stripe signature secret for real payment handling, verify signature and replay tolerance. Keep draft-only Zoho policy; no auto-send, no automatic Buffer publishing. Separate untrusted scraped text from instructions; validate outputs and require approval for publishing. Do not store secrets or customer data in public GitHub. Rotate previously identified plaintext credentials; owner confirmation required. Health/readiness distinguish process alive from configured integrations and durable store.
First run locally on existing Windows/Node environment using fixtures and existing test runner, then choose hosting only after checking existing resources, free-tier limits, uptime and persistence. Local machine is not always-on unless kept running; do not expose unauthenticated server or assume Netlify static hosting runs persistent Node server. Make is scheduling/delivery layer; use existing connection and scenario assets. No paid service or activation without approval. For T-015 propose authenticated HTTPS server bridge, secrets server-side, interface never holds service tokens. Hosting choice remains pending.

## Acceptance criteria (T-013 requirements, tests not yet written/run)
1. Existing 37 tests rerun and secret scan recorded.
2. Fixture task completes with one Notion row, correct worker, attempt=1, timestamps and evidence.
3. Concurrent duplicate and restart replay execute once, canonical result retained.
4. Controlled transient failure increments attempts and recovers; permanent failure stops with sanitized error; ambiguous external outcome goes to manual review.
5. Missing log configuration, unauthorized request and invalid/missing Stripe signature fail safely.
6. Test mode cannot send email, fulfill real payment or publish content.
7. Real Make controlled run correlates actual execution ID to Notion row; independently inspect both.
8. Restart preserves task state; logging failure reconciles without repeating side effects.

## Current evidence
Make scenario 7278569 Google Sheets addRow succeeded Dec 2, execution b100b6772ccc4e05b1c868d2439259ac. Notion Task Log returned zero rows in prior live audit. GitHub access resolved; repository reported public (older docs say private). No live engine test or deployment verified. Claude should update coordination files and implement on own branch; KY review before activation. No changes to existing code made in this review.
