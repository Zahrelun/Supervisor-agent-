import { getJson, SourceError, stripHtml } from './http.js';
import { relevance, MIN_RELEVANCE } from './relevance.js';
import { selectQueries } from './http.js';

const BASE = 'https://hacker-news.firebaseio.com/v0';

/**
 * Hacker News through its OFFICIAL read-only Firebase API (the GitHub
 * HackerNews/API page: "There is currently no rate limit"; no API terms
 * stated; docs repo labelled MIT). This API has no keyword search, so the
 * adapter reads the latest Ask HN stories (up to 200 ids, first `maxItems`
 * fetched) and matches them to the queries locally. Cost per run: 1 + maxItems
 * small requests. Ask HN is where people post unmet needs ("is there a tool
 * for..."), which is why it is the one list read.
 */
export class HackerNewsAdapter {
  constructor({ fetchImpl, maxItems = 40, concurrency = 5, lookbackDays = 30, timeoutMs } = {}) {
    Object.assign(this, { fetchImpl, maxItems, concurrency, lookbackDays, timeoutMs });
    this.name = 'hackernews';
    this.themes = ['business_automation', 'unmet_needs', 'financial_opportunities', 'consumer_problems'];
  }

  async search({ queries, now = new Date() }) {
    const { run } = selectQueries(queries, this.themes, 1000);
    const opts = { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs };
    const ids = await getJson(`${BASE}/askstories.json`, opts);
    if (!Array.isArray(ids)) throw new SourceError('bad_response', 'unexpected response shape');
    const cutoff = now.getTime() / 1000 - this.lookbackDays * 86400;
    const wanted = ids.slice(0, this.maxItems);
    const stories = [];
    let failed = 0;
    for (let i = 0; i < wanted.length; i += this.concurrency) {
      const batch = await Promise.all(wanted.slice(i, i + this.concurrency).map((id) => getJson(`${BASE}/item/${id}.json`, opts).catch(() => { failed += 1; return null; })));
      stories.push(...batch.filter(Boolean));
    }
    if (wanted.length > 0 && failed === wanted.length) throw new SourceError('network', 'every item request failed', { transient: true });

    const items = [];
    const diagnostics = { listed: ids.length, requested: wanted.length, fetched: stories.length, failedItems: failed, inWindow: 0, matched: 0 };
    for (const s of stories) {
      if (!s || s.deleted || s.dead || s.type !== 'story' || !(s.time >= cutoff)) continue;
      diagnostics.inWindow += 1;
      const item = { title: stripHtml(s.title, 200), body: stripHtml(s.text ?? '') };
      const best = run.map((q) => ({ q, r: relevance(item, q.q) })).sort((a, b) => b.r - a.r)[0];
      if (!best || best.r < MIN_RELEVANCE) continue;
      diagnostics.matched += 1;
      items.push({
        id: String(s.id), source: this.name, kind: 'discussion', theme: best.q.theme, query: best.q.q, ...item,
        url: `https://news.ycombinator.com/item?id=${s.id}`, createdAt: new Date(s.time * 1000).toISOString(),
        score: s.score ?? 0, numComments: s.descendants ?? 0,
        attribution: "Hacker News (news.ycombinator.com), official API; posts are the authors' own content",
      });
    }
    return { items, skippedQueries: 0, diagnostics, sampleTitles: stories.slice(0, 3).map((x) => stripHtml(x.title ?? '', 80)) };
  }
}
