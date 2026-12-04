import { getJson, SourceError, isoDate, daysAgo, stripHtml, selectQueries } from './http.js';

/**
 * GitHub REST search/issues for open feature requests and "is there a way
 * to…" issues: business-automation demand. Official docs: 60 requests/hour
 * unauthenticated, 5,000 authenticated; search has tighter limits. The API
 * terms let GitHub decide what is abusive use and forbid using the API to
 * collect personal information for spam or sale, so this adapter never keeps
 * usernames. A token is optional and only ever read from the environment.
 * Weak source for consumer problems: topical precision is low.
 */
export class GitHubAdapter {
  constructor({ fetchImpl, token = null, lookbackDays = 30, maxQueries = 3, timeoutMs } = {}) {
    Object.assign(this, { fetchImpl, token, lookbackDays, maxQueries, timeoutMs });
    this.name = 'github';
    this.themes = ['business_automation', 'unmet_needs'];
  }

  async search({ queries, limit = 10, now = new Date() }) {
    const { run, skipped } = selectQueries(queries, this.themes, this.maxQueries);
    const items = [];
    for (const { q, theme } of run) {
      const params = new URLSearchParams({ q: `${q} is:issue is:open created:>=${isoDate(daysAgo(now, this.lookbackDays))}`, sort: 'created', order: 'desc', per_page: String(limit) });
      const headers = { Accept: 'application/vnd.github+json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) };
      const data = await getJson(`https://api.github.com/search/issues?${params}`, { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs, headers });
      if (!Array.isArray(data?.items)) throw new SourceError('bad_response', 'unexpected response shape');
      for (const it of data.items) {
        items.push({
          id: String(it.id), source: this.name, kind: 'repo_issue', theme, query: q,
          title: stripHtml(it.title, 200), body: stripHtml(it.body ?? '', 1000),
          url: it.html_url, createdAt: it.created_at ?? null, score: it.reactions?.total_count ?? 0, numComments: it.comments ?? 0,
          attribution: 'GitHub issue (github.com); content belongs to its authors',
        });
      }
    }
    return { items, skippedQueries: skipped };
  }
}
