// Read-only live check of each research adapter, one small request each.
// Public documented endpoints only. No writes, no credentials needed.
// Usage: node scripts/research-live-check.mjs
import { CfpbAdapter } from '../src/integrations/research/cfpb.js';
import { FederalRegisterAdapter } from '../src/integrations/research/federalRegister.js';
import { HackerNewsAdapter } from '../src/integrations/research/hackerNewsOfficial.js';
import { StackExchangeAdapter } from '../src/integrations/research/stackExchange.js';
import { GitHubAdapter } from '../src/integrations/research/github.js';
import { GovRssAdapter } from '../src/integrations/research/rss.js';
import { ResearchClient } from '../src/integrations/research/researchClient.js';

const opts = { maxQueries: 1, timeoutMs: 15000 };
const adapters = [new CfpbAdapter(opts), new FederalRegisterAdapter(opts), new HackerNewsAdapter(opts), new StackExchangeAdapter({ ...opts, sites: ['money'] }), new GitHubAdapter(opts), new GovRssAdapter({ timeoutMs: 15000 })];
const queries = [
  { theme: 'consumer_problems', q: 'debt collector' },
  { theme: 'financial_opportunities', q: 'surplus funds' },
  { theme: 'business_automation', q: 'automate invoices' },
];
for (const a of adapters) {
  const started = Date.now();
  try {
    const { items } = await a.search({ queries, limit: 3 });
    console.log(`${a.name.padEnd(17)} OK    items=${items.length} ${Date.now() - started}ms ${items[0] ? '| ' + items[0].title.slice(0, 70) + ' | ' + items[0].url : ''}`);
  } catch (e) {
    console.log(`${a.name.padEnd(17)} FAIL  ${e.code ?? 'error'}${e.transient ? ' (transient)' : ''} ${String(e.message).slice(0, 80)}`);
  }
}
const { items, report } = await new ResearchClient({ adapters }).search({ queries, limit: 3 }).catch((e) => ({ items: [], report: e.report }));
console.log('\nCombined run (merge): items=%d', items.length);
console.table(report.map((r) => ({ adapter: r.adapter, status: r.status, items: r.items ?? '', code: r.code ?? '' })));
