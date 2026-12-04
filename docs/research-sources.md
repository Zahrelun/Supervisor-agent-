# Research sources: terms, limits and status (checked 2026-12-04)

Purpose: replace Reddit as a required dependency with interchangeable adapters over public APIs, RSS and official datasets. Adapters live in `src/integrations/research/`, query themes in `src/config/researchQueries.js`, wired into the Intelligence worker through `researchClient`. Reddit stays available as an optional source (`redditClient`).

**How to read the evidence column.** *Verified* = read on the provider's own page during this check. *Secondary* = third-party article or mirror. *Not verified* = I could not retrieve it. Anything not Verified needs a human to read the provider's terms before commercial use. This is a technical check, not legal advice.

| Source | Access | Key / cost | Limits | Terms / commercial use | Fit for our themes | Status |
|---|---|---|---|---|---|---|
| **CFPB Consumer Complaint Database** | Public search API | No key stated on pages read. Free. | None stated on pages read. API parameter docs did not render here. | **Verified** (consumerfinance.gov): "All complaint data we publish is freely available for anyone to use, analyze, and build on." Disclaimers: not a statistical sample; complaints are not "information" under the Information Quality Act. No license text. | Best for consumer problems (debt, credit reporting, mortgages). Real complaints in consumers' words. | Implemented. Request shape and detail-page URL pattern **not verified**. Narratives used only as aggregate signals, never to contact anyone. |
| **Federal Register API v1** | Public REST, JSON | **Verified:** "No API keys are needed." Free. | None stated. Pagination stops at the first 2,000 results (use date ranges). | Page states no copyright or public-domain position. Only restriction found: do not use OFR/NARA logos or seals. | Regulatory changes, a leading indicator of emerging demand (new rules create new compliance problems). | Implemented. Parameter names **Secondary** (third-party article). |
| **Hacker News (Algolia search API)** | Public REST, JSON | No key. Free. | 10,000/hour/IP, **Secondary only**. Official page needs JavaScript and did not render. | **Not verified.** HN Firebase docs state no rate limit and show an MIT license label for the docs repo, but state no API terms. HN site Terms of Use not read. Posts belong to their authors. | Business automation and emerging demand. Weak for consumer problems. | Implemented. Response shape **Secondary**. |
| **Stack Exchange API 2.3** | Public REST, JSON | Key optional and free (stackapps registration), **Secondary**. | 300 requests/day/IP without a key, 10,000 with a key, **Secondary** (one source says itself it is unverified). `backoff` field must be honored (adapter does). | **Not verified.** Official API terms not retrieved. User content is CC BY-SA, so output carries attribution and a link back. | Consumer money and legal questions (money, law sites). | Implemented. Read the official API terms before commercial use. |
| **GitHub REST search** | Public REST, JSON | Token optional. Free. | **Verified:** 60/hour unauthenticated, 5,000 authenticated; search has stricter limits (figures not on that page). Live check from the sandbox returned a search limit of 30/minute, which suggests the sandbox proxy adds credentials, so treat that number as not representative of your machine. | **Verified (ToS section H):** GitHub decides what counts as abusive use; do not share tokens to exceed limits; do not use the API to collect data for spam or sell users' personal information. Adapter keeps no usernames. | Business automation: feature requests and "is there a way to" issues. Low topical precision, confirmed in the live sample. | Implemented. **Live-verified** response shape. |
| **Government RSS (FTC)** | RSS feeds | None. Free. | None stated. | Feed list **Verified** on ftc.gov: press releases, consumer-protection press releases, competition, business blog, inspector general. **No RSS exists for consumer alerts.** No usage terms on that page. | Enforcement and scam trends. Low volume. | Implemented (small parser). Not run live: sandbox cannot resolve ftc.gov. |
| **Reddit** | Official API, access restricted | Requires approval (not granted) | n/a | n/a | Original source for the Lead Finder | Demoted to optional. Nothing depends on it. |

No source needs payment. The only optional credentials are a free Stack Exchange key and a GitHub token, read from `STACKEXCHANGE_KEY` and `GITHUB_TOKEN`, never stored in the repo.

## Request budgets (per run, defaults)

Each adapter makes at most one request per selected query, capped by `maxQueries` (HN 6, Stack Exchange 6 per site, CFPB 6, Federal Register 6, GitHub 3; RSS one request per feed). With the 11 default queries, Stack Exchange uses at most 12 of its 300 anonymous daily requests per run. Skipped queries are reported, not silently dropped.

## Access rules the code enforces

- Only the documented endpoints above and official feeds are called. No HTML scraping, no headless browsing, no alternate routes after a refusal.
- An identifying User-Agent on every request, a timeout (10 s) and a response-size cap (2 MB).
- A 403/404 is reported as permanent, a 429/503 as `rate_limited` with `Retry-After` kept. Neither is retried against another route. Stack Exchange `backoff` and a spent quota stop further calls locally.
- A source failure never fails the run. The report lists each source as ok or failed with the reason. If every source fails the worker reports `failed`.

## Fallback modes

`merge` (default): ask every adapter, combine, dedupe by URL. `first_success`: ask in priority order and stop at the first adapter that returns items. Both are tested.

## What each theme maps to

| Theme | Sources that answer |
|---|---|
| consumer_problems | CFPB, Federal Register, Stack Exchange, Hacker News, gov RSS |
| financial_opportunities | CFPB, Federal Register, Stack Exchange, Hacker News, gov RSS |
| business_automation | Hacker News, GitHub |

Business-automation and financial-opportunity items have no matching product by design. They are kept for the owner with a `category` and are never marked `actionable`.

## Open items before commercial use

1. Read the official Stack Exchange API terms and the Hacker News terms of use (not retrieved here).
2. Confirm the CFPB API request shape and detail-page URL against its live documentation (the docs page did not render).
3. Run `node scripts/research-live-check.mjs` on the Windows machine. The sandbox can only reach GitHub.
