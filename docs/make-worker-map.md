# Make scenario audit and worker map (read-only), 2026-12-04

Evidence source: Make MCP read calls (`scenarios_list`, `scenarios_get`, `connections_list`, `hooks_list`, `executions_list`) on team 2270454, plus a Notion query of the Supervisor Task Log. Nothing was run, activated, edited or created. Dates are UTC.

## Scenarios found (8)

| ID | Name | Schedule | Active | Runs | Modules | Notes |
|---|---|---|---|---|---|---|
| 7296210 | Supervisor / Controlled end-to-end test | on-demand | **yes** | 3, all status 1 (SUCCESS), no errors | StartSubscenario → notion:createDataSourceItem → google-sheets:addRow → notion:updateADatabaseItem → ReturnData | Input `task_id`; outputs `notion_id`, `sheet_row`. Hardcodes Task, Worker=Supervisor, Sheets text `TEST ONLY`. Runs started via an OpenAI MCP client on 2026-12-03 (20:56, 21:13, 23:48). On-demand only, so nothing fires on a schedule, but it is in the active state. |
| 7301455 | Supervisor / Canonical Notion intake test | on-demand | no | 0 | same pattern | Filter allows only task `DOTTY-T012-NOTION-INTAKE-001`. Matching Task Log row is still `Received`, attempts 0. |
| 7278569 | Supervisor / Google Sheets write test | on-demand | no | 1 (b100b6772ccc4e05b1c868d2439259ac, SUCCESS) | google-sheets:addRow | Activated then deactivated on 2026-12-02. |
| 7177018 | Lead Finder | daily 08:00 | no | 0 | reddit:WatchSubredditThingsByCategory, anthropic-claude:simpleTextPrompt, google-sheets:addRow, zoho-mail:createDraft | Never run. No Reddit, Anthropic or Zoho connection exists. `createDraft` would create a real draft in the admin mailbox. |
| 7193742 | Viral Content Engine | every 15 min | no | 0 | zoho-mail:newEmail, anysite:searchRedditPosts, builtin:BasicAggregator, anthropic-claude:simpleTextPrompt, buffer:ActionCreateStatus, google-sheets:addRow | Never run. Buffer connection exists, so this is the one scenario that could publish if activated. Buffer queue publishes with no approval step. |
| 5426067 | Integration Notion | every 15 min | no | 992 historic | notion:watchDatabaseItems, anthropic-claude, buffer | Legacy, from June. Uses the Buffer connection. |
| 5431362 | Integration Stability AI | every 15 min | no | 0 | stability-ai | Legacy. |

No webhooks or mailhooks exist (`hooks_list` returned empty).

## Connections found (6)

| ID | App | Used by | Gives workers |
|---|---|---|---|
| 9482195 | Notion Internal (three exist: 9473130, 9482161, 9482195; only 9482195 is used) | 7296210, 7301455, 5426067 | Task Log row create/update through Make |
| 12641100 | Google (useeitunbound@gmail.com), 5 scopes | 7278569, 7296210, 7301455 | Sheets `Opportunities` row append |
| 9481075 | Buffer (`useeitllc`) | 5426067, 7193742 | Publishing. Must stay unused. |
| 9491028 | Stability AI | none | Image generation. Paid. Unused. |

**Missing: Zoho Mail, Reddit, Anysite, Anthropic.** Without them 7177018 and 7193742 cannot run (B-003 stands).

## Worker → module map

| Worker | Engine side (this repo) | Make module needed | Connection | Status |
|---|---|---|---|---|
| Intelligence | `IntelligenceWorker.execute`; reads public Reddit JSON, no credentials | `reddit:WatchSubredditThingsByCategory` or `anysite:searchRedditPosts` as an alternative source | none exist | Sandbox cannot reach Reddit (DNS fails). Needs a run on the Windows machine or a Make connection. Fixture-verified only. |
| Lead Classifier | `LeadClassifier.execute`, rule-based | none. Optional `anthropic-claude:simpleTextPrompt` (paid, not needed) | none needed | Fixture-verified. Dotty's 2026-12-03 Task Log rows show it routed through the supervisor, but that code is not on GitHub. |
| Email Writer | `EmailWriter.execute` produces a `zohoDraft` payload | `zoho-mail:createDraft` (fields fromAddress, toAddress[], subject, content, mailFormat) | **none** | Payload shape matches the 7177018 blueprint mapper. Live draft creation not authorized. |
| Content | `ContentWorker.execute` produces owner-review drafts | none. Do **not** wire `buffer:ActionCreateStatus`. Sheets `addRow` or Notion for review queue | Google 12641100 / Notion 9482195 exist | Fixture-verified. Publishing disabled in code. |
| Fulfillment | `FulfillmentWorker.execute`, fixtures only | none today. A Stripe trigger would need a Stripe connection or the engine webhook. | none | Fixture-verified. Engine route is not deployable until Codex's controls land. |
| Renewal | `RenewalWorker.execute` read-only report | none | none | Fixture-verified. The CRM is in-memory, so there is no real license data to report on yet. |
| All six (logging) | envelope → Task Log (see `docs/worker-execution-interface.md`) | `scenario-service:StartSubscenario` + `notion:createDataSourceItem` / `updateADatabaseItem` + `google-sheets:addRow`, as in 7296210 | 9482195, 12641100 | Pattern proven by 3 successful runs. 7296210 itself is a fixture, not a general dispatcher. |

## Independent read-only checks and what they returned

| Check | Result |
|---|---|
| Make `scenarios_get` 7296210, 7278569, 7301455 | Blueprints read; match the table above. |
| Make `executions_list` 7296210 | 3 executions, all `SUCCESS`: fe55c7fbd19d4714be6363f51799e420, d7fb042d5d4b4781adfd2de75d4ecb34, 7ef1ddd8c886490fb9d15f7c8bfc6d6d. |
| Make `executions_list` 7278569 | 1 execution `SUCCESS`: b100b6772ccc4e05b1c868d2439259ac. Matches KY's handoff. |
| Task Log query (5 rows) | Rows cite those execution IDs: `fe55…` (DOTTY-T012-20261203-RESTART-001, Completed), `d7fb…` (DOTTY-T012-20261203-E2E-002, Completed), `7ef1…` (KY-20261203-E2E-001, Completed). Execution IDs in Notion match Make's own list, so they are not invented. Also one local-fixture row (Verified, no Make ID) and one `Received` row (DOTTY-T012-NOTION-INTAKE-001). The earlier "zero rows" audit result is out of date. |
| Google Sheets read of `Opportunities` (rows the Notion summaries cite: 3, 4, 5) | **Permission denied** for Claude's Google connector. The sheet belongs to a different Google account (useeitunbound@gmail.com). The row numbers in Notion are therefore not independently confirmed by Claude. |
| Public Reddit fetch from the sandbox (`PublicRedditClient`, r/tenant, limit 3) | Failed: `fetch failed ENOTFOUND`. The sandbox cannot resolve the host. |

## Update 2026-12-04 (Phase 3): Zoho connection and Reddit

| Check | Result |
|---|---|
| `connections_list` | Connection 12672151 "Unbound's Zoho Mail connection", app zoho-mail, OAuth, visibility team, used by scenario 7177018 only. |
| `connections_get` 12672151 | Scopes: `ZohoMail.accounts.READ`, `ZohoMail.messages.CREATE`, `ZohoMail.organization.accounts.READ`. The API response has no live-status field, so "status OK" is the owner's statement; the only thing Claude can confirm is that the connection exists and is attached. |
| `scenarios_get` 7177018 | `zoho-mail:createDraft` module has connection 12672151, account admin@useeitllc.com, `setupValidation.valid: true`, filter "Hot leads only", mailFormat html, toAddress admin@useeitllc.com. Scenario inactive, 0 executions, last edited 2026-12-04 08:04 UTC. |
| Still not configured in 7177018 | Trigger `reddit:WatchSubredditThingsByCategory` (no Reddit connection, no epoch), `anthropic-claude:simpleTextPrompt` (model field empty, no Anthropic connection), `google-sheets:addRow` (no connection, empty mapper). The scenario cannot run as built. |

Two things to know. First, the `ZohoMail.messages.CREATE` scope name does not separate drafts from sending. As I understand Zoho's scope documentation, the same scope covers both, so draft-only is enforced by which module the scenario uses, not by the connection. Treat the connection as able to send. Second, the draft in 7177018 is addressed to admin@useeitllc.com (a note to yourself), not to a lead.

Reddit-free path: the engine's Intelligence worker now takes a research client (see `docs/research-sources.md`). The Make scenario was not edited. Replacing its Reddit trigger would mean either an HTTP module calling public APIs directly (and an Anthropic connection, which is paid) or feeding it from the engine once the engine is hosted. That is a decision for the owner and KY.
