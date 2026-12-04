# Unified Supervisor persistence milestone

December 4, 2026 · `codex/integration-qa`

| Source | Revision | Integration |
|---|---|---|
| Codex secured runtime and fixture intake | `db9d1c7`, including security baseline `5ee8aac` | Retained authenticated loopback HTTP, payload limits, Stripe test-only verification, metadata-only audit output, draft-only delivery, and no outbound research or publishing in the runtime. |
| Dotty persistent multi-worker execution | `d27fd9473c48312969bc5ccdb2db18814e76457c` | Merged at `de2653e`. Kept the existing secured legacy runner when resolving the shared-file add/add conflict. Dotty's new queue, worker routes, Notion projection and delivery-claim tests are integrated. |
| Claude research adapters | `0256bbb9c490645e59939bfcb70468577bb4a585` | Merged at `20577ee`. Preserved HTTPS source checks. The secured server and local execution route map use fixture sources. |
| Integration changes | `590646a6fcf7e018b04385de1f0958e28f5a17eb` | Added the unattended demonstration and CI step. Enforced research response caps during streaming, held timeout through body consumption, declined redirects and removed raw transport failures from provider reports. |

The trusted CLI runs Dotty's multi-worker queue. The pre-existing authenticated HTTP fixture route still runs the legacy synthetic Lead Classifier path. The multi-worker route map allows leads, renewal reports, supplied-fixture intelligence, and content drafts. Email sending, fulfillment, publishing and outbound research are excluded from that queue. The Notion publisher requires an injected transport and is separate from local queue execution.

## Independent evidence

| Check | Command | Observed |
|---|---|---|
| Dotty isolated baseline | `git archive d27fd94` into an empty directory, then `node --test --test-isolation=none` | 93 passed, 0 failed, 0 skipped. |
| Complete integration, Node 24.22.3 | `npm test` and `node --test --test-isolation=none` | 124 passed, 0 failed, 0 skipped in each run. |
| Unattended controlled run | `node scripts/demo-unattended-queue.mjs` | Three completions from one worker launch. Lead Classifier, Renewal and Content each recorded 3/3 checks and one attempt. Fresh processes recognized three duplicate inputs and executed zero tasks after restart. |
| Worker regression smoke | `node scripts/worker-fixture-run.mjs` | Six worker fixtures completed. Payment replay left one transaction and license. Email sent count zero. Publishing disabled. |
| Repository checks | `bash scripts/check-no-secrets.sh` and `git diff --check` | Passed. |

The combined regressions exercised simultaneous OS process claims, conflict detection for the same idempotency key with changed input, recovery of expired pure work and fencing of stale results. Simulated possible external outcomes went to `Needs Manual Review` while the worker advanced unrelated tasks. Notion transport fixtures verified at most one create attempt after a lost acknowledgment and reconciliation to the same page. The existing suite also checks HTTP authorization, JSON limits, Stripe signature and live-event rejection, draft and publishing controls, and provider isolation.

Independently read the existing three rows in the Supervisor Task Log saved view. All were marked Test Run and Completed, with one attempt, 3/3 verification checks and blank Make Execution IDs. The Notion read confirms the historical completions. The fresh local demonstration confirms the restart behavior independently. It made no live writes.

| Idempotency key | Task Log row |
|---|---|
| `DOTTY-PERSISTENCE-DEMO-20261204-1` | [Lead Classifier](https://app.notion.com/p/42cb564bad8d81ebb39af14dd0c1bab7) |
| `DOTTY-PERSISTENCE-DEMO-20261204-2` | [Renewal](https://app.notion.com/p/42cb564bad8d814a9703db5a354b7dbd) |
| `DOTTY-PERSISTENCE-DEMO-20261204-3` | [Content](https://app.notion.com/p/42cb564bad8d816784dbcc7f25c914a2) |

## Minimum continuous-operation setup

- One existing always-on owner-managed computer with Node 24, a restricted service account, and a private local directory for the same SQLite ledger on every launch. Verify sleep settings, filesystem permissions and reboot behavior on that machine.
- Use the host's existing scheduler to run `run-persistent-queue.mjs work` periodically against the same ledger. Configure automatic startup after reboot, no overlapping scheduled runs, job-failure visibility, a SQLite-aware backup and a tested restore. This needs no public listener or paid hosting.
- Approved ingress and one trusted Notion publisher per ledger are required for continuous connected operation. Scope connector access to the existing Task Log. Reconcile ambiguous writes by exact Task ID. Decide the intake authorization and canonical key strategy before adding Make scheduling. Verify operation quotas at expected volume.
- Production CRM durability, payment idempotency across restarts, live draft creation and live provider approval remain open. The inactive saved Make publishing scenario still needs its queue action disabled or replaced before activation. The configured alternative research providers require separate approval and live checks for any provider not already independently verified. B-001 credential rotation remains open.

No default-branch merge, live Notion write, public exposure, scenario activation or production action was performed for this milestone.
