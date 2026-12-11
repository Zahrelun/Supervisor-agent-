# Dec 11: Read-only release gate check

Checked 2026-12-11T15:02:42.101Z UTC using Make team list and scenario detail, GitHub ref comparison and workflow lookup. No fixture was rerun, no configuration was changed, and there is no execution ID from this check.

- **Verified:** Legacy Make fixture 7296210 is now inactive. Its saved on-demand module sequence still contains Notion create/update and Sheets append. Keep it off; retirement does not remove the old fallback from prior code. The other seven scenarios returned by the team list, including the later fixture scenarios and Lead Finder, are also inactive. This is not a claim about other workspaces.
- **Verified:** `codex/integration-qa` still resolves to `5f88f1085bc57508979bd8f0deeba148282a2db1`. No workflow runs returned for that commit. GitHub did not resolve `codex/windows-restore-acceptance` or the locally reported abbreviated revision. Treat the Dec 10 local combined run as an overlay, not a remote pass. Use [the pinned test patch](2026-12-10-dotty-mandatory-restore-reservation.md) as the handoff, not as a requirement to override newer compatible Codex changes.
- **Reported, not independently rerun:** Owner-machine session reported 153/153 Windows regressions and 53/53 targeted checks, and later reported registration of a disabled fixture task. Registration is not reboot recovery. Two synthetic assignments were reported queued; their post-reboot status was not available to this check.

## Before a connected pilot

1. Read back the pushed review SHA and the CI run/job on that same SHA. Verify the guarded path and test-only constraints before enabling any external writer. Do not call the retired scenario, including to see whether it is reachable.
2. With separately authorized owner-controlled reboot, confirm the isolated fixture task ran at the expected boot, completed the two original task IDs without repetition, and retained its independent dispatch hold. Compare attempt counts and verification entries before and after boot, confirm zero external effects, and disable the fixture task after acceptance. Do not infer success from registration or ordinary process restart.
3. Keep first useful Lead Finder work read-only and owner-visible, with no outreach, publishing, payments or unattended production writes. Separate buyer intent from referral fit.
