# DECISIONS

Append-only. New decisions go at the bottom. To change a decision, add a new entry that supersedes it.
Status values: Proposed, Accepted, Superseded. "Accepted" here means the owner or the lead engineer accepted it. KY reviews every Accepted entry and records agreement or objection under it.

---

## D-001: Use this repo as the shared project repo
Date: 2026-11-28. Status: Accepted (Claude, pending owner and KY confirmation).
This private repo already held a working supervisor and six-worker implementation with 37 passing tests. Reusing it follows the owner's "do not restart" instruction. Changes so far are additive only: new files and folders, nothing existing rewritten.
KY review: _pending_

## D-002: Ownership and branch rules
Date: 2026-11-28. Status: Accepted (Claude, pending KY review).
One owner per path (table in PROJECT_STATE.md). Non-owners propose changes through HANDOFF.md "Requests" or a branch named `<author>/<topic>`. The owner merges. This prevents two models editing the same file at once.
KY review: _pending_

## D-003: Make.com is the delivery and scheduling layer
Date: 2026-11-28. Status: Accepted.
Existing Make scenarios and connections are reused. Scenario blueprints are exported to `make/` with connection IDs replaced by placeholders. Scenarios stay inactive until connected and test-run.
KY review: _pending_

## D-004: No credentials in the repo
Date: 2026-11-28. Status: Accepted (owner instruction).
Secrets live in Make connections or host environment variables. `.gitignore` blocks env and key files, and `scripts/check-no-secrets.sh` runs before every commit. Plaintext credential files found in Drive are a blocker (B-001).
KY review: _pending_

## D-005: Outbound mail comes from admin@useeitllc.com through Zoho, as drafts
Date: 2026-11-24. Status: Accepted (owner instruction).
The Lead Finder creates Zoho drafts, not sends. A person reviews before anything goes to a lead. Note that `src/integrations/emailSender.js` uses Resend. Which sender the engine should use is open and goes to KY under T-010.
KY review: _pending_

## D-006: Interface colors
Date: 2026-11-25. Status: Accepted (owner instruction).
Free-plan apps show in blue, the best pick for a step in purple with a star, and all other options in black. Each also carries a text tag so color is not the only signal. "Best pick" is Claude's recommendation for that step, not a measured ranking. "Free" means a free plan exists, with limits.
KY review: _pending_

## D-007: Viral Content Engine safety rules
Date: 2026-11-25. Status: Accepted (Claude), needs KY review under T-018.
- Runs only on email from admin@useeitllc.com whose subject starts with `Viral:`.
- Scraped posts are treated as untrusted data in the prompt.
- The model may not copy posts, invent facts, or mention source sites.
- Posts go to the Buffer queue. Known risk: Buffer publishes queued posts at the next slot automatically, so there is no approval step. Options to close this are open.
KY review: _pending_

## D-008 Worker result envelope (2026-12-04, Claude)
Every worker exposes `execute(assignment)` and returns one envelope: task ID, assignment type, worker, status (`completed`, `needs_manual_review`, `rejected`, `failed`), result, verification evidence, sources, errors, manual-review reasons, timestamps. It lives in `src/workers/contract.js`. A worker is `completed` only when every verification check passes. The envelope is a return value, not storage. Persistence belongs to Dotty's execution layer. KY review: pending.

## D-009 Role split from the owner's 2026-12-04 assignment (2026-12-04, Claude)
Claude: worker functionality. Dotty: persistent execution, duplicate prevention, recovery, Notion/Make logging. Codex: endpoint security, authentication, regression tests, CI. KY: architecture, verification, Make workflow. Claude stopped before building a task store or auth middleware, although an earlier message from the owner asked me to prioritize T-012 and the security fixes. The later assignment says not to create a competing task database. If the owner wants Claude to do T-012 or the security fixes after all, say so and the ownership table changes.

## D-011 Task ID is required and never generated (2026-12-04, Claude, from KY/owner instruction)
`executeWorker` rejects an assignment with no usable `taskId` before running anything, and the ID in the envelope is exactly the caller's. `completed` also requires non-empty verification evidence. Tests: `test/workerContractGuards.test.js`. KY review: pending.

## D-012 Reddit is optional; research uses interchangeable adapters (2026-12-04, Claude, from owner's Phase 3 amendment)
`IntelligenceWorker` takes a `researchClient` (CFPB, Federal Register, Hacker News, Stack Exchange, GitHub, government RSS) or an optional `redditClient`. One failing source never fails a run; all failing reports `failed`. Public documented endpoints only, no scraping or bypass. Business-automation and financial-opportunity items are kept with a category and are never `actionable` without a matching product. KY review: pending.

## D-010 Draft-only email enforced in code (2026-12-04, Claude)
`EmailWriter` now always returns `mode: draft`. High confidence is kept as `wouldAutoSend` for review only. The orchestrator no longer calls `emailSender.send()`. This closes the D-005 contradiction KY found. Commit fec2f60.

## D-013 Research findings in five classes; complaints aggregate-only (2026-12-04, Claude, from owner's refinement request)
Classes: existing-product, new-business, financial, emerging-problem, informational. An item that matches no product is never discarded. Unmatched opportunities go to an owner-review record (estimated cost, barriers, demand, evidence, confidence capped at 0.7; estimates are heuristics by business model and labelled so). Only an existing-product match can be `actionable`. CFPB complaints are used as group counts of at least 3, with no ids, narratives, links or persisted keys; they are never leads. Stack Exchange and Algolia HN are opt-in until terms are read. Default Hacker News adapter uses the official Firebase API. KY review: pending.
