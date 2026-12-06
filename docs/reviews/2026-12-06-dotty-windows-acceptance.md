# Windows fixture acceptance after the SQLite teardown fix

Use this revision for the Windows fixture acceptance section of the Dec 4 release-candidate guide. The earlier e058bd8 revision predates the cleanup fix for Windows file-in-use errors. The integration branch's newer 5f88f10 commit changed only TEST_RESULTS.md relative to e4cae2a.

- **Verified:** [Hosted Windows job](https://github.com/Zahrelun/Supervisor-agent-/actions/runs/47480803302/job/145551012488), on Node 26.14.0 at e4cae2a, passed 141/141 and the demo blocked three duplicates and executed zero on restart.
- **Not verified:** Owner's Windows computer after the fix, local Task Scheduler, reboot/restore, or connected operation on that computer. The scheduled Make proof covers one assignment, not a connected batch.

## Run on the intended Windows host

Use PowerShell with Git and Node 24 or newer already installed. No provider keys, payment, customer data, or network listener. Clone into a new temporary directory without modifying an existing checkout. The queue demo uses an isolated ledger.

```powershell
$ErrorActionPreference = 'Stop'
$checkout = Join-Path $env:TEMP ('supervisor-acceptance-' + [guid]::NewGuid().ToString('N'))
git clone --branch codex/integration-qa --single-branch https://github.com/Zahrelun/Supervisor-agent-.git $checkout
if ($LASTEXITCODE -ne 0) { throw 'Clone failed' }
Set-Location $checkout
git checkout --detach e4cae2a2125ce6cb67b28e43f34a1661d43d5fac
if ($LASTEXITCODE -ne 0) { throw 'Checkout failed' }
git rev-parse HEAD
node.exe --version
$nodeMajor = node.exe -p 'process.versions.node.split(String.fromCharCode(46))[0]'
if ($LASTEXITCODE -ne 0 -or [int]$nodeMajor -lt 24) { throw 'Node 24 or later required' }
node.exe --test --test-isolation=none
if ($LASTEXITCODE -ne 0) { throw 'Regression suite failed' }
node.exe scripts/demo-unattended-queue.mjs
if ($LASTEXITCODE -ne 0) { throw 'Queue demo failed' }
```

Capture the commit, actual Node version, counts, and any error. Expected: 141 tests, zero failures/skips, three verified demo assignments, three duplicates, and zero work after restart. Do not set up Task Scheduler, change the host's power policy, or switch on any live workflow as part of this fixture test.
