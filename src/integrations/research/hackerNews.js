import { getJson, SourceError, stripHtml, daysAgo, selectQueries } from './http.js';

/**
 * Hacker News via the Algolia HN Search API (search_by_date, stories only).
 * No key. Official docs state no rate limit for the Firebase API; the Algolia
 * limit (10,000/hour/IP) is from a third-party article and is NOT verified.
 * Used for business-automation and emerging-demand signals.
 */
export class HackerNewsAdapter {
  constructor({ fetchImpl, lookbackDays = 30, maxQueries = 6, timeoutMs } = {}) {
    Object.assign(this, { fetchImpl, lookbackDays, maxQueries, timeoutMs });
    this.name = 'hackernews';
    this.themes = ['business_automation', 'financial_opportunities', 'consumer_problems'];
  }

  async search({ queries, limit = 10, now = new Date() }) {
    const { run, skipped } = selectQueries(queries, this.themes, this.maxQueries);
    const since = Math.floor(daysAgo(now, this.lookbackDays).getTime() / 1000);
    const items = [];
    for (const { q, theme } of run) {
      const url = `https://hn.algolia.com/api/v1/search_by_date?${new URLSearchParams({ query: q, tags: 'story', hitsPerPage: String(limit), numericFilters: `created_at_i>${since}` })}`;
      const data = await getJson(url, { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs });
      if (!Array.isArray(data?.hits)) throw new SourceError('bad_response', 'unexpected response shape');
      for (const hit of data.hits) {
        items.push({
          id: String(hit.objectID), source: this.name, kind: 'discussion', theme,
          title: stripHtml(hit.title, 200), body: stripHtml(hit.story_text ?? ''),
          url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
          createdAt: hit.created_at ?? null, score: hit.points ?? 0, numComments: hit.num_comments ?? 0,
          attribution: 'Hacker News (news.ycombinator.com); posts are the authors\' own content',
        });
      }
    }
    return { items, skippedQueries: skipped };
  }
}
