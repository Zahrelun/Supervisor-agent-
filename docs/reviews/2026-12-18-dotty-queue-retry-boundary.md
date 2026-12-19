# Queue retry boundary and shortlist receipt evidence — 2026-12-18

Base: `4f70bf1699983959c3f66143206a01b0a897be56`. Queue fix: `42fec5baef28136ed3a65488e2f5b5552888a61f`. Tested remote revision: `994e2e4099b3e38c6c84390893eb872bbec6603b`.

On Linux, Node 24.24.0, the first two combined runs passed 113/114: an existing retry test stopped after one attempt instead of three. A baseline run also passed 109/109, consistent with a timing race. With an injected clock the new boundary test reproduced it deterministically on the old implementation (one attempt instead of two). A retry that became ready after the empty claim was filtered out of the next-due query. The query now includes already-ready work, while preserving the Intelligence concurrency exclusion. The regression completes the same task in two attempts in the same invocation.

Five separate mock shortlist receipt cases reopened separate temporary ledgers after losing the write response. One exact bound row verified; missing row, stale revision, wrong slot and duplicate rows remained blocked for review. Each case allowed one mock write attempt and no repeat. This is SQLite-backed fixture evidence, not actual Sheets, a separate process restart, or provider delivery validation.

```sh
node --test --test-name-pattern='becoming due' test/dottyShortlistReceiptFixture.test.js # reproduced on baseline queue source
node --test test/dottyShortlistReceiptFixture.test.js
npm test
bash scripts/check-no-secrets.sh
```

After fix: 6/6 targeted tests; three local full runs and a fresh download of the exact remote revision each passed 115/115. Fresh download verification: 15:05:43–15:05:45 UTC; secret scan clean. No real Make or Sheets actions or execution IDs.

For Codex: compare/cherry-pick the queue fix and regression onto the current integration candidate, then run its exact-SHA CI. No Codex refs changed. Owner-host reboot/restore receipts and connected Lead Finder acceptance remain separate.

## Dec 19 follow-up — both Codex refs already handle this retry boundary

This supersedes the cherry-pick suggestion above for these two refs. Both Codex versions already include ready items in the next-work lookup and preserve the Intelligence concurrency exclusion. Neither needed the Dec 18 queue source change for this regression. Dotty's branch still needed and retains its fix.

On Linux Node 24.24.0, copied only `test/dottyShortlistReceiptFixture.test.js` from `994e2e4099b3e38c6c84390893eb872bbec6603b` into temporary clean downloads of each Codex SHA. No Codex source edits or pushes. Ran `node --test --test-name-pattern='becoming due' test/dottyShortlistReceiptFixture.test.js` (1/1 on each), then `npm test`:

| Codex ref | Exact source SHA | Full suite with six added fixtures | UTC start |
| --- | --- | --- | --- |
| Windows restore review | `ac543c0f52a7eb5a5298b3af7e60e11247576ec5` | 159/159 | 15:01:29 |
| Integration QA | `5f88f1085bc57508979bd8f0deeba148282a2db1` | 147/147 | 15:01:35 |

For Codex: optionally retain the regression test on the target ref; no need to transplant queue code solely for this issue. This is independent local verification with an added test file, not new hosted CI or owner Windows acceptance. Legacy Lead Finder still inactive with its draft module present; no Make execution, external writes, or outreach. Private connected pilot and owner-host acceptance remain open.
