# Independent release-candidate and Lead Finder readback

2026-12-04 daily wake. This is test-only evidence, not production approval.

## Release candidate

Fresh Linux checkout of `codex/integration-qa` at `19b99a6b00ce974ffe1c593cd14c5f42ae360d00`, whose code parent is `e058bd87f9ed90cd1eb8699cbdf199f9fa147f85`. Environment: Git, Bash, Node 24.22.3 with built-in SQLite; no credentials or package downloads. Commands:

```sh
git clone --branch codex/integration-qa --single-branch https://github.com/Zahrelun/Supervisor-agent-.git supervisor-rc
cd supervisor-rc
git checkout --detach 19b99a6b00ce974ffe1c593cd14c5f42ae360d00
npm test
node scripts/demo-unattended-queue.mjs
bash scripts/check-no-secrets.sh
git diff --check
```

139 passed, 0 failed, 0 skipped. Combined queue demo: Lead Classifier, Renewal and Content completed with 1 attempt and 3 passing checks each; 3 duplicate intake receipts; 0 executed after a fresh process reopened the ledger. Secret scan and diff check passed. Read-only provider check: the original scheduled fixture still has exactly one successful Make execution (`60e223c30c1d4797ab6eb5ae06248943`), one matching original Notion row (Completed, Attempts=1, matching execution ID), one matching Opportunities row (6 in A1:H50); isolated scenario 7301455 is inactive. The prior fixture was not replayed or changed.

## Lead-only pilot preflight

2026-12-04 15:06:10–15:06:11 UTC: used a new temporary SQLite file and separate Node invocations of `node scripts/run-persistent-queue.mjs enqueue "$db" "$fixtures"`, `node scripts/run-persistent-queue.mjs work "$db" '{"limit":20}'`, then repeated both commands against the same DB in fresh processes. Three `type: "lead", testRun: true` entries used unique keys `lead-qa-clear`, `lead-qa-unclear`, `lead-qa-short` and `input.fields.message` values `LIHEAP denied me over missing documentation`, `help`, `LIHEAP denied`, respectively. All ran once. The clear fixture matched the documentation explainer; both uncertain fixtures reached Needs Manual Review. All three keys were blocked on replay and 0 executed after restart. No customer data, connector writes, drafts, messages, payment or publishing.

**Codex follow-up:** the short fixture was held correctly by the queue, but its nested classifier result still recommended `send_email` and returned three passing checks. Any future delivery must use committed queue disposition, not the nested recommendation. Before any outreach wiring, make the worker contract itself suppress delivery recommendations on uncertain classifications and add a regression test for short product-matched input. For the shortlist-only pilot, omit messaging entirely.

The saved Lead Finder (7177018) remains inactive. Read-only inspection found a Reddit polling trigger without a connection, an Anthropic step missing its model configuration, and a Sheets module without a connection. The connected Zoho draft module was not used. A shortlist-only pilot can use a separately approved source, local rules, and Sheets review; there is no need to activate the legacy scenario or use a paid LLM for this test.
