# Supervisor Agent

The operations engine behind Unbound Status: a supervisor that routes every
incoming lead to the right specialized worker, six workers that each do one
job, and a Notion layer that logs everything for audit and training.

This repo is a working implementation of that architecture — not a demo. It
runs with zero required external services (in-memory CRM, in-memory Notion
logger, rule-based classification) and upgrades to real integrations
(Notion, Stripe, Anthropic, Reddit) purely through environment variables.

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

Every one of these logs its output via `notionLogger` (`src/integrations/notionLogger.js`),
the system of record for what the workers did — distinct from the CRM, which
manages customer relationships (`src/integrations/crm.js`).

## Running it

```bash
npm test          # runs the full suite (node's built-in test runner, no deps)
npm start          # starts the HTTP server on :8787 (or $PORT)
```

### HTTP endpoints (`src/index.js`)

| Method | Path                          | Trigger                          |
|--------|-------------------------------|-----------------------------------|
| POST   | `/webhooks/form`               | Lead-shaped trigger (form/tool)   |
| POST   | `/webhooks/stripe`             | Stripe webhook (fulfillment)      |
| POST   | `/internal/renewal-sweep`      | Scheduled renewal check           |
| POST   | `/internal/intelligence-scan`  | Scheduled Reddit scan             |
| GET    | `/health`                      | Health check                      |

### Configuration (all optional — everything has an in-memory/rule-based default)

| Variable | Effect |
|---|---|
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Lead Classifier uses Claude to phrase the problem in plain language instead of static templates. |
| `NOTION_TOKEN`, `NOTION_DB_LEADS`, `NOTION_DB_EMAILS`, `NOTION_DB_FULFILLMENT`, `NOTION_DB_RENEWALS`, `NOTION_DB_INTELLIGENCE`, `NOTION_DB_CONTENT` | Logs go to real Notion databases instead of in-memory. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Email Writer's `auto_send` drafts are actually sent via Resend instead of only logged. `RESEND_FROM_EMAIL` must be a verified sender/domain in your Resend account. |
| `STRIPE_WEBHOOK_SECRET` | Enables signature verification on `/webhooks/stripe`. |
| `PORT` | HTTP server port (default `8787`). |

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
    emailSender.js              logging/in-memory + real Resend sender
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
