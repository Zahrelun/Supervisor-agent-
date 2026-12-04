// Read-only live check of each research adapter, one small request each.
// Public documented endpoints only. No writes, no credentials needed.
// Usage: node scripts/research-live-check.mjs           (normal check)
//        node scripts/research-live-check.mjs --probe   (broad queries that must return items; proves non-empty parsing)
import { CfpbAdapter } from '../src/integrations/research/cfpb.js';
import { FederalRegisterAdapter } from '../src/integrations/research/federalRegister.js';
import { HackerNewsAdapter } from '../src/integrations/research/hackerNewsOfficial.js';
import { StackExchangeAdapter } from '../src/integrations/research/stackExchange.js';
import { GitHubAdapter } from '../src/integrations/research/github.js';
import { GovRssAdapter } from '../src/integrations/research/rss.js';
import { ResearchClient } from '../src/integrations/research/researchClient.js';

const PROBE = process.argv.includes('--probe');
const opts = { maxQueries: 1, timeoutMs: 15000, ...(PROBE ? { lookbackDays: 3650 } : {}) };
const adapters = [new CfpbAdapter(opts), new FederalRegisterAdapter(opts), new HackerNewsAdapter(opts), new StackExchangeAdapter({ ...opts, sites: ['money'] }), new GitHubAdapter(opts), new GovRssAdapter({ timeoutMs: 15000 })];
// Probe queries are deliberately broad so an empty result means a parsing or request problem, not a quiet news week.
const queries = PROBE
  ? [{ theme: 'consumer_problems', q: 'mortgage' }, { theme: 'financial_opportunities', q: 'tax' }, { theme: 'business_automation', q: 'ask' }]
  : [
    { theme: 'consumer_problems', q: 'debt collector' },
    { theme: 'financial_opportunities', q: 'surplus funds' },
    { theme: 'business_automation', q: 'automate invoices' },
  ];
let probeFailures = 0;
for (const a of adapters) {
  const started = Date.now();
  try {
    const { items, diagnostics, queryTotals, sampleTitles } = await a.search({ queries, limit: 3 });
    if (PROBE && items.length === 0) probeFailures += 1;
    console.log(`${a.name.padEnd(17)} OK    items=${items.length} ${Date.now() - started}ms ${items[0] ? '| ' + items[0].title.slice(0, 70) + ' | ' + items[0].url : ''}`);
    if (diagnostics) console.log('                  diagnostics', JSON.stringify(diagnostics), sampleTitles ? 'sample=' + JSON.stringify(sampleTitles) : '');
    if (queryTotals) console.log('                  api totals  ', JSON.stringify(queryTotals));
  } catch (e) {
    if (PROBE) probeFailures += 1;
    console.log(`${a.name.padEnd(17)} FAIL  ${e.code ?? 'error'}${e.transient ? ' (transient)' : ''} ${String(e.message).slice(0, 80)}`);
  }
}
const { items, report } = await new ResearchClient({ adapters }).search({ queries, limit: 3 }).catch((e) => ({ items: [], report: e.report }));
console.log('\nCombined run (merge): items=%d', items.length);
console.table(report.map((r) => ({ adapter: r.adapter, status: r.status, items: r.items ?? '', filteredIrrelevant: r.filteredIrrelevant ?? '', code: r.code ?? '' })));
if (PROBE) { console.log(probeFailures === 0 ? 'PROBE PASS: every adapter returned items' : `PROBE: ${probeFailures} adapter(s) failed or returned no items; their parsing is NOT confirmed`); process.exitCode = probeFailures ? 1 : 0; }
