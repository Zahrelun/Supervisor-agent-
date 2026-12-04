# Worker contract ↔ persistent execution layer (Dotty)

Status: proposed by Claude 2026-12-04, unreviewed by Dotty and KY. Source of truth for the code: `src/workers/contract.js`.
This file describes an interface. It does not add a task store, and nothing here persists anything.

## Division of work

| Concern | Owner |
|---|---|
| Assignment shape, worker logic, result envelope, verification evidence | Claude (this repo, `src/workers/`) |
| Task ID issuance, idempotency key claim, attempts, retries, restart recovery, Notion/Make logging | Dotty |
| Authentication, request validation, Stripe verification, CI | Codex |

## Calling a worker

```js
const envelope = await worker.execute({
  taskId: 'DOTTY-T012-…',   // REQUIRED. Issued by the execution layer. Reused unchanged on every retry and replay.
  type: 'lead',             // Notion "Assignment Type"
  input: { … },             // worker-specific, see below
  approved: true,           // only where the worker requires it (Email Writer)
});
```

Rules the code enforces (tests in `test/workerContractGuards.test.js`):
1. No `taskId` (missing, blank, non-string) → `status: 'rejected'`, error code `missing_task_id`, `taskId: null`. The worker function does not run. No replacement ID is ever generated.
2. `completed` requires at least one verification check and all checks passing. Empty evidence → `needs_manual_review` with reason `no verification evidence produced`.
3. A thrown error → `failed` with a sanitized message (credential-shaped strings redacted, 300 chars max). Workers do not retry; retry policy is Dotty's.
4. Workers hold no state between calls except what the CRM/reddit client they were constructed with holds.

## Envelope → Task Log columns (mapping for Dotty to implement)

| Envelope field | Notion Supervisor Task Log column | Note |
|---|---|---|
| `taskId` | Task ID | Same value in the row on every update. |
| `assignmentType` | Assignment Type | Must be one of the existing select options. |
| `worker` | Worker | Values already match the select options: Lead Classifier, Email Writer, Fulfillment, Renewal, Intelligence, Content. |
| `status` | Status | `completed` → Verified then Completed; `needs_manual_review` → Needs Manual Review; `failed` → Failed (or retry); `rejected` → Failed with the error text. Lifecycle ordering is Dotty's. |
| `errors[].message` | Error | Already sanitized. |
| `timestamps.startedAt` / `finishedAt` | Started / Finished | |
| `result` (summarized) + `verification` pass count + `sources` count | Result Summary | Keep detailed output in per-worker logs correlated by Task ID. |
| not produced by workers | Attempts, Idempotency Key, Make Execution ID, Test Run | Owned by the execution layer. Workers never invent a Make execution ID. |

## Inputs and outputs per worker

| Worker | `type` | `input` | `result` (key fields) | Side effects |
|---|---|---|---|---|
| Lead Classifier | `lead` | RawLead `{id, source, email?, fields, receivedAt}` | pillar, product, `recommendations`, `confidence`, `uncertain`, `reviewReasons`, nextAction | none |
| Email Writer | `lead` | classifier output; assignment must have `approved: true` | `draft`, `zohoDraft` `{fromAddress, toAddress[], subject, content, mailFormat, action:'draft'}`, `sent:false` | none. Creating the Zoho draft is a separate, unapproved step. |
| Fulfillment | `payment` | parsed payment event incl. `livemode`, `transactionId` | status `fulfilled`/`declined`/`duplicate`/`ignored`, access code | writes to the CRM it was given. `livemode:true` refused unless `productionApproved`. Duplicate = same `transactionId` already in CRM. |
| Renewal | `renewal_check` | `{now?}` | read-only report with notification windows | none (CRM verified unchanged) |
| Intelligence | `opportunity_scan` / `problem_scan` | `{threads?, subreddits?, mode?, knownFindingKeys?, previousFrequencies?}` | opportunities (source URL, timestamps, credibility, confidence), `newFindingKeys`, `duplicatesSkipped`, problems | read-only network call only when `threads` is not supplied |
| Content | `content_request` | `{problem, pillar, verified:true, sources[], formats?}` | `drafts[]` with `status:'draft_for_owner_review'`, `publishing:'disabled'` | none |

## What Dotty must supply for duplicate prevention across runs

- Persist `result.newFindingKeys` from Intelligence and pass them back as `knownFindingKeys`. The worker dedupes within a run and against that list, nothing else.
- Fulfillment duplicate protection is only as durable as the CRM passed in. The in-memory CRM resets on restart, so a restarted process would fulfill the same payment again unless the execution layer's idempotency claim stops it first. That claim is the real protection.

## Open questions for Dotty / KY

1. Dotty's persistent layer is not on GitHub. Task Log rows reference "37 baseline + 5 fixture tests" and a local runner. Please push it to a branch so Claude and KY can review the call sites.
2. Make scenario 7296210 hardcodes Task "Controlled integration test", Worker "Supervisor" and a `TEST ONLY` Sheets row. It is a test fixture, not a general dispatcher. A real dispatcher needs inputs for worker, status and summary.
