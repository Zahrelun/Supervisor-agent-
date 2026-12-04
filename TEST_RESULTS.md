# TEST_RESULTS

Evidence log. Newest first. If something is not listed as run, it was not run.

## Claude runs

| Date | What | Command or method | Result |
|---|---|---|---|
| 2026-11-28 | Engine unit tests | `npm test` on Node v22.23.5 | 37 run, 37 pass, 0 fail, 0 skipped, 0.54 s |
| 2026-11-28 | Secret scan of the tree | `bash scripts/check-no-secrets.sh` | Clean on the final tree. Negative check: a planted fake payment-key string was caught (exit 1), then removed. Patterns are a safety net, not a guarantee. |
| 2026-11-28 | Pipeline Sketch page load | Headless Chromium, viral template opened, Post step expanded, light theme | Loaded, no page errors. One screenshot reviewed by eye. |

## Not run (as of 2026-11-28)

- Engine HTTP server (`npm start`) against real requests
- Any real integration: Notion, Stripe signature verification with a real secret, Anthropic, Reddit, Resend
- Make scenarios 7177018 (Lead Finder) and 7193742 (Viral Content Engine): never executed, not connected
- Pipeline Sketch on a phone-width screen, in dark theme, and for every template; keyboard use of the platform chips
- Idempotency, duplicate blocking, retry and controlled-failure behavior (not implemented yet, T-012)

## 2026-12-04 Claude: worker integration (branch claude/worker-integration, commit fec2f60)

Environment: sandbox, Node v22.23.5. No network calls, no Make runs, no Notion writes.

| Check | Command | Result |
|---|---|---|
| Full suite | `npm test` | 51 tests, 51 pass, 0 fail (37 existing, 14 new in `test/workerContract.test.js`). Two existing tests were changed on purpose: they asserted `auto_send`, which D-005 forbids. |
| Secret scan | `bash scripts/check-no-secrets.sh` | clean. It first flagged key-shaped fake strings in my new test; I rewrote the test to build them at runtime. |
| Mutation check | made `InMemoryCrm.hasTransaction` always return false, ran `npm test` | 1 failure (the fulfillment replay test), so duplicate-fulfillment protection is really tested. Change reverted. |
| Fixture run of all six workers | `node scripts/worker-fixture-run.mjs` | Every worker returned the standard envelope with status `completed` and all verification checks passing. Replay of the same payment returned `duplicate`; CRM held 1 transaction and 1 license. Email result `sent: false`. Content drafts `publishing: disabled`. |

What the new tests assert (outputs, not just status): classifier flags an unclear lead for review; Email Writer holds unapproved assignments and builds a Zoho draft from admin@useeitllc.com with action `draft`; Fulfillment refuses wrong amount, unknown product and live-mode events and never double-fulfills; Renewal report computes windows and leaves the CRM unchanged; Intelligence dedupes, drops weak sources to non-actionable, ignores injected instructions in thread text, and redacts credentials from errors; Content holds unverified or unsourced research and cites every source URL.

Not run: live Reddit/Notion/Zoho/Make; Make scenario 7296210; any restart, concurrency or Notion-row test (those belong to Dotty's execution layer).

## 2026-12-04 Claude: integration readiness (branch claude/worker-integration)

| Check | Result |
|---|---|
| `npm test` after the changes | 58 tests, 58 pass, 0 fail (51 before, 7 new in `test/workerContractGuards.test.js`). |
| Mutation A: allow empty verification evidence | 1 failure (the empty-evidence test). Reverted. |
| Mutation B: remove the task ID guard | 3 failures (missing-ID test, six-worker readiness test, refused-fulfillment-leaves-CRM-untouched test). Reverted. |
| `bash scripts/check-no-secrets.sh` | clean |
| Make read-only audit | See `docs/make-worker-map.md`. Make's execution list and the Task Log agree on three successful runs of scenario 7296210 (IDs fe55c7fb…, d7fb042d…, 7ef1ddd8…) and one of 7278569 (b100b677…). |
| Google Sheets read of the `Opportunities` rows | Permission denied for Claude's Google connector. Sheet rows 3, 4, 5 cited in Notion are not independently confirmed by Claude. |
| Public Reddit fetch from the sandbox | `ENOTFOUND`. No live research data retrieved. |

Not run, by instruction or lack of access: any Make scenario run (7296210 writes a Notion row and a Sheets row, so it is not a read-only check), Zoho draft creation, Buffer, Stripe, Anthropic API, a live read-only research scan.

## 2026-12-04 Claude: Phase 3 research adapters (branch claude/worker-integration)

| Check | Result |
|---|---|
| `npm test` | 76 tests, 76 pass, 0 fail (58 before, 18 new in `test/researchAdapters.test.js`). |
| Mutation A: one adapter failure aborts the whole run | 5 failures (both fallback modes, all-fail case, two Intelligence worker tests). Reverted. |
| Mutation B: ignore Stack Exchange `backoff` | 1 failure (backoff/quota test). Reverted. |
| `bash scripts/check-no-secrets.sh` | clean |
| Live read-only check, `node scripts/research-live-check.mjs`, one query per adapter, from the sandbox | **GitHub: OK**, 3 items, real response parsed (e.g. "Overnight test report 2026-12-04", github.com issue link), 641 ms. **CFPB, Federal Register, Hacker News, Stack Exchange, gov RSS: all failed with `network` / `ENOTFOUND`.** The sandbox cannot resolve those hosts. That is a sandbox restriction, not evidence about the sites. |
| Combined run (merge) of all six, live | Returned 3 items from GitHub; per-source report listed five `failed` (network) and one `ok`. Real-world confirmation that one working source carries the run when the rest are unreachable. |
| Zoho connection 12672151 (read-only) | Exists, attached to 7177018 `createDraft`, module validation `valid: true`. Live connection status is not exposed by the API, so not independently confirmed. Details in `docs/make-worker-map.md`. |

What fixtures prove and do not prove: the adapter tests use responses shaped like each provider's documented format. Only GitHub's shape was confirmed against a live response. CFPB, Federal Register, HN and Stack Exchange parsers are unconfirmed against live data until the check is run on a machine that can reach them.

Not run: any Make scenario, Zoho draft creation, sending, publishing, payments, paid APIs.

## KY independent verification

_No entries yet. KY appends dated rows here: what was checked, how, result._

## 2026-12-04, research intelligence refinement (Claude)
| Check | Result |
|---|---|
| `npm test` | **85 of 85 pass** (9 new in `test/researchRefinement.test.js`, one existing test updated for the CFPB no-URL design) |
| Mutation checks (each reverted, suite clean after) | Removing the complaint exclusion fails the anonymity test. Lowering the minimum group size to 1 fails 2 tests. Making every category actionable fails 2. Dropping informational items fails the five-class test. All four caught. |
| `bash scripts/check-no-secrets.sh` | clean |
| Relevance filter on live GitHub search | 40 items fetched across 4 queries, 0 kept after the title-hit rule; all 40 were unrelated issues. Shows noise removal only. Recall on true matches is covered by fixtures, not live data. An earlier 0.5-only rule kept 3 of 40 and at least two were still off-topic, which is why the title-hit rule was added. |
| Live check from the sandbox | GitHub only reachable; every other host `ENOTFOUND` (sandbox restriction). CFPB, Federal Register, official HN and FTC parsing remain fixture-only (T-027). |
| Codex wiring patch | `git apply --check` clean on this branch; applied in a temp copy, 85 of 85 pass. Not applied on this branch. |
| Terms | CFPB parameters and CC0 license, Federal Register reuse (1 CFR 2.6) and HN official API verified. Stack Exchange and Algolia terms still not retrieved, so both are opt-in. |

## 2026-12-04 ~03:37 CT, T-027 Windows live research check (reported by the owner; Claude did not run it)
| Source | Items | Reading |
|---|---|---|
| CFPB | 0 | **Unexplained.** The query was 'debt collector' over a 60-day window, which should match many complaints. Not yet distinguishable between "API returned total 0" and "response parsed to nothing". |
| Federal Register | 1 | Non-empty parse likely confirmed by this one item, but only its title/URL were reported. |
| Hacker News (official) | 0 | Plausible: the adapter reads about 40 latest Ask HN stories and needs a 2-term, title-hit match to 'automate invoices'. Not proven. |
| Stack Exchange (opt-in) | 0 | Plausible but unproven: money site only, 30-day window. |
| GitHub | 3 | Parsing confirmed live (also in the sandbox). |
| Government RSS | 0 | **Bug found by code review:** `limit` (3 in the check) was applied to the first entries read, before keyword filtering. Fixed, regression test added. |
| Combined merge run | 1 | Consistent with the relevance filter dropping GitHub's 3 off-topic issues (the same filter measured in the sandbox) and keeping the Federal Register item, which is exempt from relevance. **Inferred, not observed**: the per-source `filteredIrrelevant` column was not in the owner's output. |
No connection or DNS errors on any source. **Not yet marked fully operational:** only GitHub (and probably Federal Register) have confirmed non-empty parsing. CFPB, Hacker News, Stack Exchange and RSS have never produced a parsed live item.

Changes made in response (commit follows): RSS limit fix; `diagnostics` returned by the official HN and RSS adapters (items listed, fetched, in window, matched; entries parsed, kept); `node scripts/research-live-check.mjs --probe` uses broad queries and a 10-year window so an empty result means a request or parsing problem, and exits non-zero if any adapter fails or returns nothing; the check now also prints CFPB's API-reported total and the per-source filtered-irrelevant count. Sandbox run of `--probe`: correctly reports 5 of 6 unreachable and exits non-zero; GitHub returns items. `npm test`: 86 of 86 pass.
**Owner/KY action:** run `node scripts/research-live-check.mjs --probe` and then the normal check on the Windows machine and paste the full output including the diagnostics lines and table.
