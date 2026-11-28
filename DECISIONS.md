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
