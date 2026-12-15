# Dec 15 restore candidate and Lead Finder test evidence

Codex's separate Windows restore review ref became visible at `ac543c0f52a7eb5a5298b3af7e60e11247576ec5`. [GitHub push run 49505109577](https://github.com/Zahrelun/Supervisor-agent-/actions/runs/49505109577) passed on hosted Windows (job 152405145668) and Ubuntu (152405145954), including the secret check, test command and unattended demo. Independently ran Linux Node 24.24.0 from 15:04:19.571 to 15:04:22.655 UTC: 153/153 and secret scan clean; demo: 3 completed once, 3 duplicates, 0 work on restart. This is not raw owner PC boot evidence, deployment, connected Make verification or a merge to the integration branch.

Offline commands at that pinned revision:
```sh
bash scripts/check-no-secrets.sh
NODE_ENV=test node --test --test-isolation=none
NODE_ENV=test node scripts/demo-unattended-queue.mjs
```

Separate fixture-only acceptance model in Dotty commit `3c593ec8fed6781abc6487309288958b2d4803de`: 10/10 targeted with the Codex review source (15:04:38 UTC), plus 109/109 single-process tests with secret scan clean on the Dotty tree (15:04:53–15:04:56 UTC). It keeps program fit from counting as buying evidence, holds wrong deliverable/product/organization, expired or invalid dates, missing provenance and unverified worker output, and allows a matching **synthetic** record only into synthetic review. This is a test contract, not a running shortlist gate or source-discovery route. No production code was changed. No outbound effects, saves to the shortlist, payments or outreach were performed.

Next: keep provider delivery disabled; compare private owner-host receipts to the exact registered task and code revision when available. Keep qualification, authorized sourcing, and actual storefront fulfillment separately gated.
