# Lead shortlist amendment rehearsal — 2026-12-17

Fixture-only on Linux Node 24.24.0. Base `127094eb6a71849e39ec01654b2b0918b01e7561`; verified script `a3c698033f9649774b40882abc2cd50f799dfba9`.

```sh
node scripts/demo-lead-shortlist-amendments.mjs
npm test
bash scripts/check-no-secrets.sh
```

109/109 regression tests passed; secret scan clean. Fresh queue CLI processes completed four synthetic revisions, one attempt each. The mock uses the existing 12-column private-sheet layout in a separate disposable SQLite DB. Revision-specific queue identities and one stable source/product projection key are intentionally different. The latest revision replaces the row; duplicate or older revisions cannot overwrite it.

| Rev | Review decision | Queue task ID | Start → finish UTC (2026-12-17) |
| --- | --- | --- | --- |
| 1 | Review only | DOTTY-0897cd5b-673e-404e-9f53-bae84b9c2f01 | 15:06:01.776 → 15:06:01.780 |
| 2 | Hold: scope changed | DOTTY-f5c74da6-72f0-45f2-9762-4f836d38f020 | 15:06:01.982 → 15:06:01.986 |
| 3 | Hold: deadline expired | DOTTY-726f9eaf-246a-42a6-a39f-45156902f4ed | 15:06:02.157 → 15:06:02.160 |
| 4 | Review only | DOTTY-226c0b2c-ad12-48b5-bf51-41934b4919de | 15:06:02.319 → 15:06:02.322 |

One projection row; four duplicate intakes and four repeat/stale projections blocked; fresh queue process ran zero additional tasks. An initial fixture run used punctuation the queue rejected in idempotency keys; switched to a permitted key format before the measured pass. Zero provider calls; no Make execution ID, connected Sheet writes, live intake or outreach.

For Codex: this is a fixture, not a production serializer or Sheets concurrency guarantee. A future connected test should use a separate allowlisted test destination, literal text cells, durable row binding and read-back after an ambiguous write, and omit all mail/draft paths. Confirm permitted source and the owner-host scheduler/restore receipts separately. No change to existing Make scenarios or Codex refs.
