import { getJson, SourceError, stripHtml, decodeEntities, daysAgo, selectQueries } from './http.js';

/**
 * OPT-IN ONLY (not in the default client): the official API Terms of Use
 * could not be retrieved in full, so commercial-use and attribution rules are
 * unverified. Stack Exchange API 2.3, search/advanced. Quota reported by secondary sources:
 * 300 requests/day/IP without a key, 10,000 with a free key (NOT verified
 * against official docs from this environment). The API's `backoff` field is
 * honored: calls made before the backoff expires fail locally as rate_limited
 * instead of hitting the API. Content is user-contributed under CC BY-SA, so
 * outputs carry an attribution string. Official API terms were not retrieved:
 * read them before any commercial use.
 */
export class StackExchangeAdapter {
  constructor({ fetchImpl, key = null, sites = ['money', 'law'], lookbackDays = 30, maxQueries = 6, timeoutMs, now = () => new Date() } = {}) {
    Object.assign(this, { fetchImpl, key, sites, lookbackDays, maxQueries, timeoutMs, nowFn: now });
    this.name = 'stackexchange';
    this.themes = ['consumer_problems', 'financial_opportunities'];
    this.blockedUntil = 0;
    this.quotaRemaining = null;
  }

  async search({ queries, limit = 10, now = this.nowFn() }) {
    const { run, skipped } = selectQueries(queries, this.themes, this.maxQueries);
    const fromdate = Math.floor(daysAgo(now, this.lookbackDays).getTime() / 1000);
    const items = [];
    for (const site of this.sites) {
      for (const { q, theme } of run) {
        if (now.getTime() < this.blockedUntil) throw new SourceError('rate_limited', 'honoring API backoff', { transient: true, retryAfterMs: this.blockedUntil - now.getTime() });
        if (this.quotaRemaining === 0) throw new SourceError('quota_exhausted', 'daily quota used up', { transient: true });
        const params = new URLSearchParams({ order: 'desc', sort: 'creation', q, site, pagesize: String(limit), filter: 'withbody', fromdate: String(fromdate) });
        if (this.key) params.set('key', this.key);
        const data = await getJson(`https://api.stackexchange.com/2.3/search/advanced?${params}`, { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs });
        if (!Array.isArray(data?.items)) throw new SourceError('bad_response', 'unexpected response shape');
        if (Number.isFinite(data.backoff)) this.blockedUntil = now.getTime() + data.backoff * 1000;
        if (Number.isFinite(data.quota_remaining)) this.quotaRemaining = data.quota_remaining;
        for (const it of data.items) {
          items.push({
            id: `${site}:${it.question_id}`, source: this.name, kind: 'discussion', theme, query: q,
            title: decodeEntities(it.title).slice(0, 200), body: stripHtml(it.body),
            url: it.link, createdAt: it.creation_date ? new Date(it.creation_date * 1000).toISOString() : null,
            score: it.score ?? 0, numComments: it.answer_count ?? 0,
            attribution: `Stack Exchange (${site}); user content licensed CC BY-SA, link back to the question`,
          });
        }
      }
    }
    return { items, skippedQueries: skipped };
  }
}
