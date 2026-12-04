import { SourceError } from './http.js';
import { HackerNewsAdapter } from './hackerNewsOfficial.js';
import { HackerNewsAlgoliaAdapter } from './hackerNews.js';
import { StackExchangeAdapter } from './stackExchange.js';
import { CfpbAdapter } from './cfpb.js';
import { FederalRegisterAdapter } from './federalRegister.js';
import { GitHubAdapter } from './github.js';
import { GovRssAdapter } from './rss.js';
import { relevance, MIN_RELEVANCE, RELEVANCE_EXEMPT_KINDS } from './relevance.js';
import { SOURCE_PRIORITY } from '../../config/researchQueries.js';

/**
 * Interchangeable research sources behind one call. Each adapter returns
 * normalized items; one failing adapter never fails the run.
 *   mode 'merge' (default): ask every adapter, combine, dedupe.
 *   mode 'first_success':   ask adapters in order, stop at the first that
 *                           returns items, fall through on error or empty.
 * Results are scored against the query that produced them (items below
 * MIN_RELEVANCE are dropped and counted in the report), then ranked by
 * relevance, per-theme source priority and recency. The report says exactly
 * which sources answered, failed (and why) or were skipped. If every adapter
 * fails the call throws SourceError('all_sources_failed').
 */
export class ResearchClient {
  constructor({ adapters, mode = 'merge', priority = SOURCE_PRIORITY, minRelevance = MIN_RELEVANCE }) {
    if (!adapters?.length) throw new Error('ResearchClient needs at least one adapter');
    this.adapters = adapters;
    this.mode = mode;
    this.priority = priority;
    this.minRelevance = minRelevance;
  }

  rank(item) {
    const order = this.priority[item.theme] ?? [];
    const idx = order.indexOf(item.source);
    return idx === -1 ? order.length : idx;
  }

  async search({ queries, limit = 10, now = new Date() }) {
    const report = [];
    const collected = [];
    const queryTotals = [];
    const origin = new WeakMap();
    const ask = async (adapter) => {
      try {
        const out = await adapter.search({ queries, limit, now });
        report.push({ adapter: adapter.name, status: 'ok', items: out.items.length, skippedQueries: out.skippedQueries ?? 0, filteredIrrelevant: 0 });
        queryTotals.push(...(out.queryTotals ?? []));
        for (const it of out.items) origin.set(it, adapter.name);
        return out.items;
      } catch (error) {
        report.push({ adapter: adapter.name, status: 'failed', code: error.code ?? 'error', transient: error.transient ?? false, retryAfterMs: error.retryAfterMs ?? null, message: String(error.message).slice(0, 200) });
        return null;
      }
    };

    if (this.mode === 'first_success') {
      for (const adapter of this.adapters) {
        const items = await ask(adapter);
        if (items?.length) { collected.push(...items); break; }
      }
    } else {
      const results = await Promise.all(this.adapters.map(ask));
      for (const items of results) if (items) collected.push(...items);
    }

    const ok = report.filter((r) => r.status === 'ok').length;
    if (ok === 0) {
      const err = new SourceError('all_sources_failed', `all research sources failed: ${report.map((r) => `${r.adapter}=${r.code}`).join(', ')}`, { transient: report.every((r) => r.transient) });
      err.report = report;
      throw err;
    }

    const seen = new Set();
    const kept = [];
    for (const item of collected) {
      const key = item.url ?? `${item.source}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!RELEVANCE_EXEMPT_KINDS.has(item.kind) && item.query) {
        item.relevance = relevance(item, item.query);
        if (item.relevance < this.minRelevance) { const entry = report.find((r) => r.adapter === (origin.get(item) ?? item.source)); if (entry) entry.filteredIrrelevant += 1; continue; }
      }
      kept.push(item);
    }
    kept.sort((a, b) => (b.relevance ?? 0.8) - (a.relevance ?? 0.8) || this.rank(a) - this.rank(b) || String(b.createdAt).localeCompare(String(a.createdAt)));
    return { items: kept, report, queryTotals };
  }
}

/**
 * Default client: only sources whose terms were verified as usable without a
 * key. Opt-in sources need the owner to have read their terms:
 *   STACKEXCHANGE_ENABLED=1 (official API terms not retrieved)
 *   HN_ALGOLIA_ENABLED=1    (third-party service; terms not retrieved)
 * Optional credentials (STACKEXCHANGE_KEY, GITHUB_TOKEN) are read from the
 * environment only.
 */
export function createResearchClientFromEnv(env = process.env, overrides = {}) {
  const adapters = [
    new CfpbAdapter(overrides),
    new FederalRegisterAdapter(overrides),
    new GovRssAdapter(overrides),
    new HackerNewsAdapter(overrides),
    new GitHubAdapter({ ...overrides, token: env.GITHUB_TOKEN || null }),
  ];
  if (env.STACKEXCHANGE_ENABLED === '1') adapters.push(new StackExchangeAdapter({ ...overrides, key: env.STACKEXCHANGE_KEY || null }));
  if (env.HN_ALGOLIA_ENABLED === '1') adapters.push(new HackerNewsAlgoliaAdapter(overrides));
  return new ResearchClient({ adapters });
}
