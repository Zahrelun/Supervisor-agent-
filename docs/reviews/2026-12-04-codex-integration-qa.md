# Supervisor integration QA and production readiness

December 4, 2026 · `codex/integration-qa`

## Integrated revisions

| Component | Revision and result |
|---|---|
| Security baseline | `5ee8aac`. Retained the loopback fixture runtime, independent bearer credentials, request caps, fail-closed Stripe verification, sanitized HTTP and audit output, draft-only delivery and the Buffer-free repository blueprint. |
| Claude worker contracts | `655b7e5`, latest fetched at handoff. Integrated at `d9911ef`. The secured Stripe path calls Claude's verified fulfillment contract after authentication and validation. The legacy form route retains metadata-only audit logs and a status-only response. |
| Dotty controlled execution | `5102cbc`, latest fetched at handoff. Merged at `851ca76`. Reused the existing SQLite task, lease, audit and delivery tables. |
| Integrated queue and QA | `897e325e0904384c13102b5fed45b1d74fc770be`. Added authenticated batch intake, status checks and automatic draining of controlled lead fixtures. The leased runner calls Claude's classifier contract and records verification and completion atomically. |

The queue accepts 1–20 named synthetic fixtures per request. The HTTP receipt means SQLite committed the batch. A repeated key with the same mode gets a duplicate receipt. A conflicting mode rolls back the batch. Startup drains pending fixtures and reclaims expired leases. Terminal failures and completed tasks stay terminal. Only local, side-effect-free fixtures can retry. The status endpoint exposes status, attempt count and worker name.

## Measured verification

| Check | Command or evidence | Actual result |
|---|---|---|
| First combined run | `node --test --test-isolation=none` | 84 passed, 2 failed. A Reddit-only link filter on Claude's new opportunity path excluded a low-credibility reference expected in two tests. The final path allows HTTPS reference links across hosts, rejects credential-bearing links and retains the stricter Reddit filter on the legacy problem scan. |
| Final combined run, Node 24.22.3 | `npm test` | 87 passed, 0 failed, 0 skipped. |
| Final GitHub Actions command, local | `node --test --test-isolation=none` | 87 passed, 0 failed, 0 skipped. |
| Six-worker fixtures | `node scripts/worker-fixture-run.mjs` | All six workers completed with passing checks. Fulfillment replay left one transaction and license. Email sent count zero. Publishing disabled. Renewal left CRM unchanged. |
| Repository checks | `bash scripts/check-no-secrets.sh` and `git diff --check` | Passed. |

- The HTTP tests submitted the same three fixtures simultaneously and observed one claim per key. One failed, one completed with one attempt, and one recovered from a transient failure in two attempts. All reached terminal state from a single accepted batch without additional execution prompts.
- Restart tests covered a pending row, an expired in-flight lease with a recorded attempt, and a completed replay. Dotty's subprocess tests independently exercised the database across Node process boundaries. The HTTP tests verified the full synthetic lead path from intake and claim through routing, execution, evidence recording and completion.
- Unauthorized intake and status reads returned 401. Non-test intake returned 400. A conflicting replay returned 409 without inserting an earlier row in the same batch. Disabled and inaccessible SQLite dependencies returned 503 with no path details.
- An existing delivery reservation denied redispatch after server restart. Reconciliation of a failed provider run or incomplete history required review. Dotty's other fixture tests verified receipt conflicts, matching and mismatched provider evidence, and one canonical scenario binding. This demonstrates same-key protection for callers using the same ledger. Direct Make runs, new keys and replacement databases are outside that guard.
- Live provider execution was outside this run. No Make scenario, production workflow, customer message or publication was triggered.

## Deployment options

| Option | Cost and persistence | Availability and fit |
|---|---|---|
| Existing owner-managed Windows machine | No added hosting subscription if the machine and storage are already available. Keep the SQLite ledger on private local disk. Use a process supervisor and test backup and restore of the same ledger. | First option to evaluate. Continuous operation depends on power, sleep policy, automatic restart and assigned operational ownership. Bind to loopback. An approved outbound intake bridge could avoid a public listener. Host availability and restart behavior remain unverified. |
| Existing Make + Notion + Sheets | Reuses connections and plan. Verify the operation quota and expected volume before activation. Notion remains the audit projection and Sheets the evidence/review surface. | Suitable for approved scheduling and provider delivery alongside the durable Node process. Scenario `7296210` is an on-demand fixture. Existing scenario evidence does not establish production scheduling, general dispatch or atomic claims in Make. |
| GitHub Actions and current Cloud workspace | Existing resources cover CI and short-lived fixtures. | Suitable for validation. Runner and task-workspace lifetimes do not establish a continuously available queue or durable production storage. |

## Production-readiness checklist

- [x] Worker contracts, test-only batch intake, local atomic claims and recovery verified with fixtures.
- [x] Authentication, raw Stripe verification, size limits, redaction and draft-only/no-publish controls independently tested.
- [x] Failed or uncertain controlled delivery is blocked from same-key redispatch through the existing ledger.
- [ ] General assignment dispatcher and durable real inputs. The current persistent queue executes only synthetic lead fixtures. The other five worker contracts were verified separately. Actual production CRM durability and cross-restart payment idempotency are still required.
- [ ] Integrate approved Make/Notion delivery with explicit owner authorization, a canonical assignment key and independently read-back Notion and Sheets evidence. Exercise an approved interruption between an external call and receipt recording. Keep ambiguous outcomes in review.
- [ ] Approve an always-on host, private SQLite directory, restricted service account, backup/restore rehearsal, process restart and monitoring. Verify throughput and Make plan limits with representative volume.
- [ ] Verify Zoho internal draft creation after explicit approval. The owner confirmed Make connection `12672151`. Keep Zoho on `createDraft` and remove or disable automatic Buffer queueing in the saved inactive Viral Content scenario before considering activation.
- [ ] Integrate and verify Claude's compliant research adapters when available. Reddit connectivity is no longer a readiness requirement. The combined run used fixture research.
- [ ] Confirm rotation and removal of previously reported plaintext Drive credentials (B-001). Set distinct server-side bearer secrets and Stripe test configuration. Obtain owner sign-off before any production exposure, activation or real payment handling.
