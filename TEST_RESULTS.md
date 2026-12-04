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

## Codex security and QA

| Date | What | Command | Result |
|---|---|---|---|
| 2026-12-04 | Baseline at `d53ed79` | `node --test --test-isolation=none` | 37 passed, 0 failed, 0 skipped on Node 24.22.3. |
| 2026-12-04 | Security and regression at `b810085` | `npm test` and `node --test --test-isolation=none` | 44 passed, 0 failed, 0 skipped in each run. |
| 2026-12-04 | Credential guard | `bash scripts/check-no-secrets.sh` | Clean on the working tree. Isolated negative fixture rejected with no matching value in output. |

See [Codex security and QA report](docs/reviews/2026-12-04-codex-security-and-qa.md) for the endpoint audit and integration dependencies.

## Codex integration QA

| Date | Revision | Command | Actual result |
|---|---|---|---|
| 2026-12-04 | `897e325` | `npm test` and `node --test --test-isolation=none` | 87 passed, 0 failed, 0 skipped on Node 24.22.3 in each run. |
| 2026-12-04 | `897e325` | `node scripts/worker-fixture-run.mjs` | Six worker fixtures completed. Payment replay was detected. No email was sent and publishing was disabled. |

See [integration QA and production readiness](docs/reviews/2026-12-04-codex-integration-qa.md) for the source revisions, measured lifecycle evidence and remaining gates.

## Codex unified persistence QA

| Date | Revision | Command | Actual result |
|---|---|---|---|
| 2026-12-04 | `d27fd94` | Fresh archive and `node --test --test-isolation=none` | 93 passed, 0 failed, 0 skipped. |
| 2026-12-04 | `590646a` | `npm test` and `node --test --test-isolation=none` | 124 passed, 0 failed, 0 skipped in each run. |
| 2026-12-04 | `590646a` | `node scripts/demo-unattended-queue.mjs` | 3 completed, 3 duplicate submissions held, 0 executions on restart. |

See [unified persistence evidence](docs/reviews/2026-12-04-codex-unified-persistence.md) for the verified Notion rows, merge revisions and minimum continuous-operation setup.

## T-028 research and draft-only integration

- Claude `0256bbb` and Dotty `5f6ceba` were already present in the combined branch. The entry point and orchestrator now use the interchangeable research client. Runtime public reads require an explicit opt-in. Loopback tests used injected HTTP fixtures and verified unauthorized requests make no source calls, partial outage returns degraded, and total outage returns 503 with safe per-source evidence. Existing tests cover ordered fallback past errors and empty results.
- Two fresh CLI work processes exercised the actual Intelligence worker against the same SQLite ledger. They ran different assignment keys with the same source. The first reported one opportunity. The second suppressed it as a duplicate. The HTTP problem scan reports source health and the persistent CLI handles opportunity deduplication.
- Read-only Make inspection confirmed the inactive Lead Finder contains Zoho `createDraft` with fixed internal sender and recipient. The other inspected scenarios have no Zoho send step. The repository regression checks the module allowlist and fixed mail mapper. The durable queue rejects mail delivery assignments, and the worker can only build a draft payload. No live research requests, draft creations, sends or scenario changes were performed.
- A combined run exposed a queue race when a retry became due between the empty claim and retry lookup. Changed the lookup to include already-due eligible work and added a deterministic advancing clock to the regression.
- Final Node 24 runs of `npm test` and `node --test --test-isolation=none` each passed 127 tests with zero failures or skips. `node scripts/demo-unattended-queue.mjs` completed three fixtures and executed zero after restart. `bash scripts/check-no-secrets.sh` and `git diff --check` passed.
