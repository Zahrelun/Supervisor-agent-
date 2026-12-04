# Supervisor unified release candidate

December 4, 2026 · `codex/integration-qa`

| Development line | Integrated revision |
|---|---|
| Codex endpoint security and T-028 | `9dbe1f1` includes the security baseline `5ee8aac`. |
| Claude worker integration | `23a0162`. Reviewed the merged worker, report diagnostics, complaint exclusion, unsafe/malformed counts and finding-key persistence. |
| Dotty persistence and scheduled acceptance | `2fba14315b8d840b4cc711d0c601690643a45f2d`, including `5f6cebafeb0570e19732d20690de7a0640445a03`. The merge at `2f5a207` added the acceptance record. |
| Release candidate code tested | `e058bd87f9ed90cd1eb8699cbdf199f9fa147f85`. Fixed malformed research-item handling and applied relevance filtering before fallback and deduplication. |

## Verification evidence

| Executed check | Actual result |
|---|---|
| `npm test`, Node 24.22.3 on Linux | 139 passed, 0 failed, 0 skipped. |
| `node --test --test-isolation=none` | 139 passed, 0 failed, 0 skipped. |
| `node scripts/demo-unattended-queue.mjs` | The worker completed three assignments from one launch. Each had one attempt and 3/3 checks. Three duplicate submissions were blocked, and a fresh process executed zero assignments after restart. |
| `node scripts/worker-fixture-run.mjs` | All six workers completed with passing checks. Payment replay left one transaction and license. Email sent count was zero and publishing was disabled. |
| `bash scripts/check-no-secrets.sh` and `git diff --check` | Passed. |

The suite covered overlapping processes, duplicate keys, expired lease recovery, stale worker fencing, bounded transient retry, and manual reconciliation without redispatch when an external result was uncertain. It also verified HTTP authentication, Stripe test-only signatures, payload caps, sanitized diagnostics, aggregate-only complaint reporting, durable opportunity deduplication, and Zoho draft-only controls. The engine uses local fixtures by default. Public research requires explicit configuration. The approved CLI multi-worker queue accepts fixture sources; the HTTP problem scan reports source health.

Dotty's [scheduled acceptance record](2026-12-04-unattended-make-acceptance.md) documents one allowlisted Notion-to-Make assignment with a scheduler wake, a single Make execution, one Sheets row, an update to the original Notion page, and a denied repeat reservation. The [persistent execution record](2026-12-04-persistent-execution-acceptance.md) covers the separate three-task run. The release-candidate demo ran locally with new synthetic keys and temporary storage. The completed live fixture was neither executed again nor modified.

## Windows acceptance

Run these commands in PowerShell with Git for Windows and Node 24. Use a fresh directory. The commands were prepared from the same tested Linux entry points. The Windows host and Task Scheduler were not exercised.

```powershell
$ErrorActionPreference = 'Stop'
$checkout = Join-Path $env:TEMP ('supervisor-rc-' + [guid]::NewGuid().ToString('N'))
git clone --branch codex/integration-qa --single-branch https://github.com/Zahrelun/Supervisor-agent-.git $checkout
if ($LASTEXITCODE -ne 0) { throw 'Clone failed' }
Set-Location $checkout
git checkout --detach e058bd87f9ed90cd1eb8699cbdf199f9fa147f85
if ($LASTEXITCODE -ne 0) { throw 'Unable to select the tested revision' }
git rev-parse HEAD
node.exe --version
if ((node.exe -p 'Number(process.versions.node.split(".")[0])') -lt 24) { throw 'Node 24 or later is required' }
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw 'Regression suite failed' }
node.exe scripts/demo-unattended-queue.mjs
if ($LASTEXITCODE -ne 0) { throw 'Unattended demo failed' }
node.exe scripts/worker-fixture-run.mjs
if ($LASTEXITCODE -ne 0) { throw 'Worker smoke test failed' }
```

From Git Bash in the same checkout, run `bash scripts/check-no-secrets.sh`. Expect 139 test passes, three demo completions, three duplicate receipts and zero executions after restart. The demo's private temporary ledger is removed automatically. The commands require no provider access, credentials, production listener or Make scenario invocation.

## Continuous operation on existing resources

- Use the existing Windows machine if it can stay powered and awake. Node 24 and a private local NTFS directory for the durable SQLite ledger require no additional hosting subscription. Restrict the directory and service account with Windows ACLs. Use the same path across reboots and remove credentials from command lines and logs.
- After owner approval, use the existing Windows Task Scheduler to run `node.exe scripts/run-persistent-queue.mjs work <absolute-private-db-path>` from the pinned checkout at startup and on a recurring trigger. Use absolute executable and script paths, skip overlapping instances, capture exit status and last successful run, and confirm reboot recovery. The task drains bounded work and exits idle. This supplies local execution, while connected intake and projection still need an approved bridge.
- Keep the existing Notion Task Log, Make and Sheets for audit and approved delivery. Confirm operation quotas and availability at target volume. Use one trusted publisher, stable idempotency keys, one-shot reservations and exact-page reconciliation. Back up SQLite consistently, test restore, and review ambiguous outcomes before any external retry. GitHub Actions covers CI.

## Remaining production gates and intervention

- Owner confirms Windows uptime, task account and ACLs, backup/restore, alert ownership and a reboot drill. Run the Windows acceptance above. Confirm authorized connected intake and projection over multiple scheduled assignments. Dotty's one live test does not establish general scheduled throughput.
- KY reviews the original ops specification comparison (T-010), the interface and credential boundary (T-015), and saved Make content workflows for prompt injection and automatic publishing (T-018). The unified Task Log schema was approved and is mapped in code. Production dispatcher integration remains open.
- Confirm provider terms and non-empty parser evidence before scheduling public research at production volume. Keep optional sources off pending terms review. Existing B-019, B-021 and B-022 still apply.
- Confirm credential rotation (B-001), production CRM durability (B-016), payment idempotency across restarts, owner approval of draft creation, and removal of saved automatic Buffer publishing paths before activation. Enforce Zoho `createDraft` with a fixed reviewer even though the connection scope allows sending. Verify audit ownership and source/Sheets access as needed.
- Dotty's report records the prior development scheduler configuration. No schedule, deployment, live fixture, or default-branch configuration was changed for this release candidate.
