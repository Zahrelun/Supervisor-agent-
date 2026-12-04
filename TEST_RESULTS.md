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

## KY independent verification

_No entries yet. KY appends dated rows here: what was checked, how, result._

## Codex security and QA

| Date | What | Command | Result |
|---|---|---|---|
| 2026-12-04 | Baseline at `d53ed79` | `node --test --test-isolation=none` | 37 passed, 0 failed, 0 skipped on Node 24.22.3. |
| 2026-12-04 | Security and regression at `b810085` | `npm test` and `node --test --test-isolation=none` | 44 passed, 0 failed, 0 skipped in each run. |
| 2026-12-04 | Credential guard | `bash scripts/check-no-secrets.sh` | Clean on the working tree. Isolated negative fixture rejected with no matching value in output. |

See [Codex security and QA report](docs/reviews/2026-12-04-codex-security-and-qa.md) for the endpoint audit and integration dependencies.
