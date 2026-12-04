# Supervisor Agent

The operations engine behind Unbound Status: a supervisor that routes every
incoming lead to the right specialized worker, six workers that each do one
job, and a Notion layer that logs everything for audit and training.

This repo contains the Supervisor, six workers and their service adapters.
The HTTP runtime on this branch runs in fixture mode with in-memory storage.

## Architecture

```
TRIGGER (form submit, Stripe webhook, tool completion, schedule)
    │
    ▼
SUPERVISOR (src/supervisor/supervisor.js)
    │── Pillar: Legal | Benefits | Housing | Family
    │── Product hint: matched from catalog
    │── Tone: urgent | educational | reassuring | direct
    │── Route: which worker next
    │
    ├──► WORKER 1: Lead Classifier   (src/workers/leadClassifier.js)
    ├──► WORKER 2: Email Writer      (src/workers/emailWriter.js)
    ├──► WORKER 3: Fulfillment       (src/workers/fulfillmentWorker.js)  — Stripe-triggered only
    ├──► WORKER 4: Renewal           (src/workers/renewalWorker.js)      — schedule-triggered only
    ├──► WORKER 5: Intelligence      (src/workers/intelligenceWorker.js) — schedule-triggered only
    └──► WORKER 6: Content (opt.)    (src/workers/contentWorker.js)
```

`src/orchestrator/orchestrator.js` wires triggers to this flow:

- **`handleLead(rawLead)`** — form submissions and tool completions. Supervisor
  classifies, then (unless flagged) the Lead Classifier confirms the pillar,
  names the problem, matches a product, and decides the next action. If that
  action is `send_email`, the Email Writer drafts it.
- **`handleStripeWebhook({ rawBody, signatureHeader })`** — verifies the
  webhook signature and routes straight to Fulfillment. No supervisor
  routing, matching the doc: "the only worker triggered by Stripe... no
  supervisor routing needed."
- **`runRenewalSweep()`** — scheduled job. 30-day notices → 7-day final
  notices → archive for licenses that never renewed.
- **`runIntelligenceScan()`** — scheduled job. Scans configured subreddits,
  clusters threads into known problem signatures, and surfaces frequency,
  sentiment, and product gaps.
- **`runContentGeneration(source, format)`** — manual/optional. Repurposes an
  intelligence finding or classifier summary into a content piece.

The orchestrator records worker status and counts through `notionLogger`.
The HTTP runtime uses the in-memory logger and CRM for fixture runs.

## Running it

```bash
npm test          # Node 24 or later, built-in test runner and SQLite
npm start          # starts the fixture server on 127.0.0.1:8787 (or $PORT)
```

### HTTP endpoints (`src/index.js`)

| Method | Path                          | Trigger                          |
|--------|-------------------------------|-----------------------------------|
| POST   | `/webhooks/form`               | Lead-shaped trigger (form/tool)   |
| POST   | `/webhooks/stripe`             | Stripe webhook (fulfillment)      |
| POST   | `/internal/renewal-sweep`      | Scheduled renewal check           |
| POST   | `/internal/intelligence-scan`  | Scheduled research scan             |
| POST   | `/internal/controlled-assignments` | Submit a batch of durable local fixtures |
| GET    | `/internal/controlled-assignments/<key>` | Read local fixture status |
| GET    | `/health`                      | Health check                      |

### HTTP configuration

| Variable | Effect |
|---|---|
| `SUPERVISOR_FORM_TOKEN` | Bearer token for `/webhooks/form`. Use a random value of at least 32 characters. |
| `SUPERVISOR_INTERNAL_TOKEN` | Separate bearer token for both `/internal/` routes. Use a different random value of at least 32 characters. |
| `STRIPE_WEBHOOK_SECRET` | Required Stripe test webhook signing secret. The server verifies the exact body bytes and requires `livemode: false`. |
| `SUPERVISOR_FIXTURE_DB_PATH` | Absolute path to Dotty's SQLite fixture ledger in an existing private directory. Enables the local queue. |
| `SUPERVISOR_RESEARCH_MODE` | Set to `public` to enable outbound reads to the configured public API and RSS adapters. Default uses an empty local fixture. |
| `PORT` | Loopback port (default `8787`). |

Form and Stripe requests require `application/json` and are limited to 64 KiB.
The renewal sweep and intelligence scan accept authenticated POST requests with an empty body. The controlled queue uses the internal bearer token and requires JSON.
Form and Stripe responses return a status only. Renewal responses return counts.
`/health` reports process liveness.

The intelligence response contains a finding count and per-source health.
Partial failure returns `degraded` (HTTP 200). Total failure returns
`all_sources_failed` (HTTP 503). The secured runtime sends no provider
credentials for public research. The persistent CLI deduplicates opportunities
from supplied fixtures through Dotty's SQLite ledger.

The HTTP runtime ignores service credentials for Notion,
Anthropic and Resend. Worker emails are drafts. Live payment fulfillment and
automatic publishing are blocked. External execution requires owner approval and
integration with durable task tracking and an approved delivery flow.

### Durable local fixture queue

Submit one to 20 entries with `POST /internal/controlled-assignments`:

```json
{"testRun":true,"assignments":[{"key":"fixture-001"},{"key":"fixture-002","mode":"transient_once"}]}
```

The queue accepts synthetic keys and fixture modes only. A 202 response confirms
that intake was committed. The server drains accepted fixtures automatically and
recovers unfinished fixtures with expired leases when restarted on the same
SQLite file. Reusing a key with the same mode returns a duplicate receipt.
A different mode for an existing key is a conflict and rolls back the batch.
Poll the authenticated status route for completion. External Make delivery
remains a controlled operator action through Dotty's separate ledger commands.

## What you never touch

Per the ops doc, this system is designed so a human never classifies a lead,
writes a first-draft email, fulfills an order, remembers a renewal, scans
Reddit, or stares at a blank content calendar. The human reviews Intelligence
findings, decides what to build next, spot-checks emails for voice, and
handles anything flagged for manual review (`nextAction: 'flag_for_manual_review'`).

## Project layout

```
src/
  types.js                  shared vocabulary, tone/text helpers
  config/
    pillars.js               pillar list, subreddit map, keyword detection
    products.js               product catalog + keyword matching
  supervisor/
    supervisor.js             routing decisions (never customer-facing)
  workers/
    leadClassifier.js         Worker 1
    emailWriter.js             Worker 2
    fulfillmentWorker.js       Worker 3
    renewalWorker.js           Worker 4
    intelligenceWorker.js      Worker 5
    contentWorker.js           Worker 6 (optional)
  integrations/
    crm.js                     in-memory CRM
    notionLogger.js            in-memory + real Notion REST logger
    emailSender.js              draft-only adapter and in-memory test sender
    stripeWebhook.js           signature verification + event parsing
    redditClient.js            in-memory + public Reddit client
    llmClient.js               rule-based fallback + Anthropic client
  orchestrator/
    orchestrator.js            wires triggers to supervisor/workers
  index.js                    HTTP entrypoint
test/                         node:test coverage for every module
```

## Project coordination (Claude + KY)

This repo is developed by two AI engineers and the owner. Start with `PROJECT_STATE.md`, then `HANDOFF.md`. Task list: `TASK_BOARD.md`. Decisions: `DECISIONS.md`. Evidence: `TEST_RESULTS.md`. Open problems: `BLOCKERS.md`. The natural-language interface prototype lives in `interface/`, and exported Make.com scenarios in `make/`. No credentials belong in this repo; run `bash scripts/check-no-secrets.sh` before committing.
