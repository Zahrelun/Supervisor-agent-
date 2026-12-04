# Handoff to Codex: replace the default Reddit client with the research client

Owner: Codex (with Dotty where it touches persistence). Written by Claude, 2026-12-04, branch `claude/worker-integration`. Claude did not edit `src/index.js` or the orchestrator on this branch.

## What changes
`src/index.js` stops constructing `PublicRedditClient` and passes `createResearchClientFromEnv()` instead. The orchestrator constructor accepts `researchClient` and builds `IntelligenceWorker({ redditClient, researchClient })`. Reddit stays optional.

## Ready-made patch
`docs/handoffs/codex-research-client-wiring.patch` (3 hunks in `src/index.js` and `src/orchestrator/orchestrator.js`).
- `git apply --check` passes on this branch.
- Applied in a throwaway copy: `npm test` 85 of 85 pass. Not applied here and not run through the real HTTP server (D-009: not exposed).

## Default client contents
CFPB, Federal Register, government RSS, official Hacker News, GitHub (token from `GITHUB_TOKEN` if set). Stack Exchange and Algolia HN are off unless `STACKEXCHANGE_ENABLED=1` / `HN_ALGOLIA_ENABLED=1`, because their terms are unverified (`docs/research-sources.md`). Adapters make real outbound HTTP calls, so do not run the scan from a test or CI job without injecting `fetchImpl`.

## Things to check on your side
1. `runIntelligenceScan` still calls `intelligenceWorker.run()`, which returns problem findings only. The new categories, owner-review records and complaint aggregates come from `execute({ taskId, type, input })`, and the contract requires a caller-supplied `taskId`. Switching the scan to `execute` needs a persisted task ID from Dotty's layer, so I left that decision to you.
2. Persist `result.newFindingKeys` and pass them back as `input.knownFindingKeys`. Complaint ids are never in that list by design.
3. Do not log raw research items. Log the envelope; it contains aggregates only for complaints. A test scans the serialized envelope for complaint ids and narratives.
4. Notion's logger truncates payloads at 2,000 characters, so a large `ownerReview` will be cut. Store it in the Task Log row's own fields instead.
5. Run `node scripts/research-live-check.mjs` on a machine that can reach the sources before enabling the schedule (T-027).

## Not done
No scheduled scan, no HTTP exposure, no production activation, no persistence changes.
