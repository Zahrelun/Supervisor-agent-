import { SourceError } from './http.js';
import { HackerNewsAdapter } from './hackerNews.js';
import { StackExchangeAdapter } from './stackExchange.js';
import { CfpbAdapter } from './cfpb.js';
import { FederalRegisterAdapter } from './federalRegister.js';
import { GitHubAdapter } from './github.js';
import { GovRssAdapter } from './rss.js';

/**
 * Interchangeable research sources behind one call. Each adapter returns
 * normalized items; one failing adapter never fails the run.
 *   mode 'merge' (default): ask every adapter, combine, dedupe by URL.
 *   mode 'first_success':   ask adapters in priority order, stop at the first
 *                           that returns items, fall through on error or empty.
 * The report says exactly which sources answered, failed (and why) or were
 * skipped, so a degraded run is visible. If every adapter fails the call
 * throws SourceError('all_sources_failed') and the worker reports `failed`.
 */
export class ResearchClient {
  constructor({ adapters, mode = 'merge' }) {
    if (!adapters?.length) throw new Error('ResearchClient needs at least one adapter');
    this.adapters = adapters;
    this.mode = mode;
  }

  async search({ queries, limit = 10, now = new Date() }) {
    const report = [];
    const collected = [];
    const ask = async (adapter) => {
      try {
        const { items, skippedQueries } = await adapter.search({ queries, limit, now });
        report.push({ adapter: adapter.name, status: 'ok', items: items.length, skippedQueries });
        return items;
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
    const items = collected.filter((i) => i.url && !seen.has(i.url) && seen.add(i.url));
    return { items, report };
  }
}

/** Default priority: official/open sources first, no key or payment needed for any of them. */
export function createResearchClientFromEnv(env = process.env, overrides = {}) {
  const adapters = [
    new CfpbAdapter(overrides),
    new FederalRegisterAdapter(overrides),
    new HackerNewsAdapter(overrides),
    new StackExchangeAdapter({ ...overrides, key: env.STACKEXCHANGE_KEY || null }),
    new GitHubAdapter({ ...overrides, token: env.GITHUB_TOKEN || null }),
    new GovRssAdapter(overrides),
  ];
  return new ResearchClient({ adapters });
}
