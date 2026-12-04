# Research sources: terms, limits and status (checked 2026-12-04, refreshed after the refinement pass)

Purpose: replace Reddit as a required dependency with interchangeable adapters over public APIs, RSS and official datasets. Adapters live in `src/integrations/research/`, query themes in `src/config/researchQueries.js`, wired into the Intelligence worker through `researchClient`. Reddit stays available as an optional source (`redditClient`).

**How to read the evidence column.** *Verified* = read on the provider's own page during this check. *Secondary* = third-party article or mirror. *Not verified* = I could not retrieve it. Anything not Verified needs a human to read the provider's terms before commercial use. This is a technical check, not legal advice.

| Source | Access | Key / cost | Limits | Terms / commercial use | Fit for our themes | Status |
|---|---|---|---|---|---|---|
| **CFPB Consumer Complaint Database** | Public search API (`.../data-research/consumer-complaints/search/api/v1/`) | No key. Free. | None stated. | **Verified** (CFPB's own `swagger-config.yaml` in cfpb/ccdb5-api): license CC0. Site text: "All complaint data we publish is freely available for anyone to use, analyze, and build on." Disclaimers: not a statistical sample. | Best for consumer problems. | Implemented. **Request parameters verified against the CFPB spec** (`search_term`, `field=all`, `size`, `sort`, `date_received_min`, `no_aggs`; `hits.total.value`). Response parsing is fixture-only until the live check runs. **Aggregate use only by design: no narratives, companies, ZIPs or links are requested or kept.** |
| **Federal Register API v1** | Public REST, JSON | **Verified:** "No API keys are needed." Free. | None stated. Pagination stops at the first 2,000 results (use date ranges). | **Verified:** OFR/GPO reuse statement citing 1 CFR 2.6 permits reuse. Do not use OFR/NARA logos or seals. | Regulatory changes, a leading indicator of emerging demand (new rules create new compliance problems). | Implemented. Parameter names **Secondary** (third-party article). |
| **Hacker News (official Firebase API)** | `hacker-news.firebaseio.com/v0` (Ask HN list + items), default | No key. Free. | **Verified** (HackerNews/API repo): "There is currently no rate limit." The adapter fetches at most 1 + 40 small requests per run. | No API terms stated on the page. YC site terms contain language against scraping the website, so only this documented API is used. Posts belong to their authors. | Business automation, unmet needs. No server-side keyword search, so matching is local on the latest Ask HN stories. | Default adapter. Fixture-only until the live check runs. |
| **Hacker News (Algolia search)** | Third-party search API | No key. | 10,000/hour/IP, **Secondary only**. | **Not verified.** Third-party terms not retrieved. | Keyword search over all HN. | **Opt-in only** (`HN_ALGOLIA_ENABLED=1`). Not in the default client. |
| **Stack Exchange API 2.3** | Public REST, JSON | Key optional and free (stackapps registration), **Secondary**. | 300 requests/day/IP without a key, 10,000 with a key, **Secondary** (one source says itself it is unverified). `backoff` field must be honored (adapter does). | **Not verified.** Official API terms not retrieved. User content is CC BY-SA, so output carries attribution and a link back. | Consumer money and legal questions (money, law sites). | **Opt-in only** (`STACKEXCHANGE_ENABLED=1`) until the owner has read the official terms. Not in the default client. |
| **GitHub REST search** | Public REST, JSON | Token optional. Free. | **Verified:** 60/hour unauthenticated, 5,000 authenticated; search has stricter limits (figures not on that page). Live check from the sandbox returned a search limit of 30/minute, which suggests the sandbox proxy adds credentials, so treat that number as not representative of your machine. | **Verified (ToS section H):** GitHub decides what counts as abusive use; do not share tokens to exceed limits; do not use the API to collect data for spam or sell users' personal information. Adapter keeps no usernames. | Business automation: feature requests and "is there a way to" issues. Low topical precision, confirmed in the live sample. | Implemented. **Live-verified** response shape. |
| **Government RSS (FTC)** | RSS feeds | None. Free. | None stated. | Feed list **Verified** on ftc.gov: press releases, consumer-protection press releases, competition, business blog, inspector general. **No RSS exists for consumer alerts.** No usage terms on that page. | Enforcement and scam trends. Low volume. | Implemented (small parser). Not run live: sandbox cannot resolve ftc.gov. |
| **Reddit** | Official API, access restricted | Requires approval (not granted) | n/a | n/a | Original source for the Lead Finder | Demoted to optional. Nothing depends on it. |

The default client is CFPB, Federal Register, government RSS, official Hacker News and GitHub. No source needs payment. The only optional credentials are a free Stack Exchange key and a GitHub token, read from `STACKEXCHANGE_KEY` and `GITHUB_TOKEN`, never stored in the repo.

## Request budgets (per run, defaults)

Each adapter makes at most one request per selected query, capped by `maxQueries` (HN 6, Stack Exchange 6 per site, CFPB 6, Federal Register 6, GitHub 3; RSS one request per feed). With the 11 default queries, Stack Exchange uses at most 12 of its 300 anonymous daily requests per run. Skipped queries are reported, not silently dropped.

## Access rules the code enforces

- Only the documented endpoints above and official feeds are called. No HTML scraping, no headless browsing, no alternate routes after a refusal.
- An identifying User-Agent on every request, a timeout (10 s) and a response-size cap (2 MB).
- A 403/404 is reported as permanent, a 429/503 as `rate_limited` with `Retry-After` kept. Neither is retried against another route. Stack Exchange `backoff` and a spent quota stop further calls locally.
- A source failure never fails the run. The report lists each source as ok or failed with the reason. If every source fails the worker reports `failed`.

## Fallback modes

`merge` (default): ask every adapter, combine, dedupe by URL. `first_success`: ask in priority order and stop at the first adapter that returns items. Both are tested.

## Query themes and source priority

Themes: `consumer_problems`, `financial_opportunities`, `business_automation`, `unmet_needs` (`src/config/researchQueries.js`). Each theme has its own source priority list, used as the second ranking key after relevance, then recency.

## Relevance filtering

Several search APIs match any query word. Each non-complaint item is scored against the query that produced it (title hit = 1, body-only hit = 0.5, averaged). For multi-word queries an item needs at least two matched terms and at least one in the title, and a score of 0.5 or more. CFPB and Federal Register items are exempt because their server-side full-text search is authoritative. The per-source report counts how many items each source lost to this filter.

Measured on the live GitHub search (the only source reachable from the sandbox): 40 items fetched across 4 queries, 0 kept. All 40 were unrelated issues, so this shows the filter removes noise but says nothing about recall on true matches. Recall is covered only by fixture tests.

## Finding classes

`existing_product_opportunity`, `new_business_opportunity`, `financial_opportunity`, `emerging_problem`, `informational`. An item that matches no product is not discarded. Unmatched opportunities become owner-review items; regulatory and news items become emerging problems; the rest stay informational. Only an existing-product match can be `actionable`.

## Owner-review records (new business and financial)

Each record has: estimated startup cost range, barriers to entry, potential demand (mentions, distinct sources, engagement, first and last seen), supporting evidence links, and confidence (capped at 0.7). Costs and barriers are **heuristics by inferred business model**, not researched figures, and say so in the record. Competitors and pricing are not researched.

## Complaint anonymity

CFPB complaints are used only as group counts (product and issue, with the date range). Individual complaints, ids, narratives and links never appear in the worker output, the sources list, or persisted finding keys. Groups with fewer than 3 complaints are suppressed and only counted. Complaints are never leads and never contacted. Enforced by tests that scan the whole serialized envelope.

## Open items before commercial use

1. Read the official Stack Exchange API terms and Algolia's terms, then decide whether to enable those two opt-in sources.
2. Run `node scripts/research-live-check.mjs` on the Windows machine. The sandbox can only reach GitHub, so CFPB, Federal Register, official HN and FTC parsing are fixture-verified only.
3. CFPB response field names (`complaint_id`, `product`, `issue`, `date_received`) come from the spec's documented fields and my fixtures, not from a live response.
