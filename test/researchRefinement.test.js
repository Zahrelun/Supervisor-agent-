import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IntelligenceWorker, CATEGORIES } from '../src/workers/intelligenceWorker.js';
import { aggregateComplaints, buildOwnerReview, MIN_COMPLAINT_GROUP } from '../src/workers/researchFindings.js';
import { ResearchClient, createResearchClientFromEnv } from '../src/integrations/research/researchClient.js';
import { HackerNewsAdapter } from '../src/integrations/research/hackerNewsOfficial.js';
import { CfpbAdapter } from '../src/integrations/research/cfpb.js';
import { relevance } from '../src/integrations/research/relevance.js';

const NOW = new Date('2026-12-04T12:00:00Z');
const bytes = (text) => (async function* () { yield new TextEncoder().encode(text); })();
const res = (body, status = 200) => ({ status, ok: status < 300, headers: { get: () => null }, body: bytes(JSON.stringify(body)) });
const recorder = (handler) => { const calls = []; const fn = async (url) => { calls.push(String(url)); return handler(String(url)); }; fn.calls = calls; return fn; };

const base = { source: 'hackernews', kind: 'discussion', createdAt: '2026-12-02T00:00:00Z', score: 20, numComments: 9, attribution: 'x', body: '' };
const T = (id, extra) => ({ ...base, id, url: `https://news.ycombinator.com/item?id=${id}`, ...extra });
const complaint = (id, title, query = 'debt collector') => ({ id, source: 'cfpb', kind: 'complaint', theme: 'consumer_problems', query, title, body: 'PRIVATE NARRATIVE ' + id, url: null, createdAt: '2026-12-01', score: 0, numComments: 0, attribution: 'cfpb' });

const mixed = [
  T('1', { theme: 'business_automation', title: 'Ask HN: is there a way to automate invoice reminders?' }),
  T('2', { theme: 'financial_opportunities', title: 'Looking for a way to recover unclaimed surplus funds after foreclosure', source: 'github' }),
  T('3', { source: 'federal_register', kind: 'regulatory', theme: 'consumer_problems', title: 'Debt Collection Practices Rule', url: 'https://www.federalregister.gov/d/2026-1' }),
  T('4', { theme: 'business_automation', title: 'Show HN: my weekend project about gardening' }),
  T('5', { theme: 'consumer_problems', title: 'How do I get an old eviction record removed from tenant screening?', body: 'need help with an eviction record' }),
];

const worker = () => new IntelligenceWorker({ researchClient: new ResearchClient({ adapters: [{ name: 'x', search: async () => ({ items: [] }) }] }) });

test('findings split into the five classes; nothing is discarded for not matching a product', async () => {
  const env = await worker().execute({ taskId: 'R-1', type: 'research', input: { mode: 'opportunity', threads: mixed } });
  assert.equal(env.status, 'completed', JSON.stringify(env.manualReview));
  const by = (id) => env.result.opportunities.find((o) => o.sourceUrl.endsWith(id)) ?? env.result.informational.find((o) => o.sourceUrl.endsWith(id));
  assert.equal(by('id=5').category, CATEGORIES.EXISTING);
  assert.equal(by('id=1').category, CATEGORIES.NEW_BUSINESS);
  assert.equal(by('id=2').category, CATEGORIES.FINANCIAL);
  assert.equal(by('2026-1').category, CATEGORIES.EMERGING);
  assert.equal(by('id=4').category, CATEGORIES.INFO);
  assert.equal(by('id=1').actionable, false);
  assert.equal(by('id=2').actionable, false);
  assert.equal(Object.values(env.result.categoryCounts).reduce((a, b) => a + b, 0), 5);
});

test('owner review: new-business and financial items carry cost, barriers, demand, evidence and confidence', async () => {
  const env = await worker().execute({ taskId: 'R-2', type: 'research', input: { mode: 'opportunity', threads: mixed } });
  const review = env.result.ownerReview;
  assert.equal(review.length, 2);
  for (const r of review) {
    assert.ok(r.estimatedStartupCost.lowUsd <= r.estimatedStartupCost.highUsd);
    assert.equal(r.estimatedStartupCost.confidence, 'low');
    assert.ok(r.barriersToEntry.length >= 2);
    assert.ok(['low', 'medium', 'high'].includes(r.potentialDemand.level));
    assert.ok(r.supportingEvidence.every((e) => e.url.startsWith('https://')));
    assert.ok(r.confidence > 0 && r.confidence <= 0.7, 'owner-review confidence is capped');
    assert.equal(r.disposition, 'owner_review');
  }
  assert.equal(review.find((r) => r.category === CATEGORIES.FINANCIAL).model, 'regulated_financial');
  assert.ok(env.verification.some((v) => v.check.startsWith('every owner-review item') && v.passed));
});

test('complaints: aggregate only. No ids, narratives or links in the whole envelope; small groups suppressed', async () => {
  const threads = [
    ...['a', 'b', 'c', 'd'].map((i) => complaint(i, 'Debt collection: Attempts to collect debt not owed')),
    complaint('e', 'Mortgage: Trouble during payment process', 'mortgage'),
    complaint('f', 'Mortgage: Trouble during payment process', 'mortgage'),
  ];
  const env = await worker().execute({ taskId: 'R-3', type: 'research', input: { threads, queryTotals: [{ query: 'debt collector', totalMatches: 1234 }] } });
  assert.equal(env.status, 'completed', JSON.stringify(env.manualReview));
  const json = JSON.stringify(env);
  assert.doesNotMatch(json, /PRIVATE NARRATIVE/);
  assert.equal(env.result.opportunities.length, 0, 'complaints are never leads');
  assert.equal(env.result.complaintsAggregatedOnly, 6);
  const agg = env.result.emergingProblems;
  assert.equal(agg.length, 1);
  assert.equal(agg[0].complaintsInSample, 4);
  assert.equal(agg[0].totalMatchesForQuery, 1234);
  assert.equal(env.result.complaintPrivacy.suppressedGroups, 1);
  assert.equal(env.result.complaintPrivacy.suppressedComplaints, 2);
  assert.deepEqual(env.result.newFindingKeys ?? [], [], 'complaint ids are never persisted as finding keys');
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) assert.ok(!json.includes(`"id":"${id}"`));
});

test('aggregateComplaints enforces the minimum group size and cannot be lowered below it by accident', () => {
  assert.equal(MIN_COMPLAINT_GROUP, 3);
  const two = [complaint('a', 'X: y'), complaint('b', 'X: y')];
  assert.equal(aggregateComplaints(two).emergingProblems.length, 0);
  assert.equal(aggregateComplaints([...two, complaint('c', 'X: y')]).emergingProblems.length, 1);
});

test('buildOwnerReview is deterministic and tags a heuristic estimate, not research', () => {
  const f = [{ category: CATEGORIES.NEW_BUSINESS, theme: 'business_automation', query: 'q', title: 'automate invoices', source: 'github', sourceUrl: 'https://x/1', sourcePostedAt: '2026-12-01T00:00:00Z', confidence: 0.6, sourceCredibility: { level: 'medium' } }];
  const a = buildOwnerReview(f, CATEGORIES.NEW_BUSINESS);
  assert.deepEqual(a, buildOwnerReview(f, CATEGORIES.NEW_BUSINESS));
  assert.match(a[0].estimatedStartupCost.note, /Heuristic estimate/);
  assert.equal(a[0].model, 'software_automation');
});

test('relevance: unrelated results are filtered by the client and ranking prefers relevance then source priority', async () => {
  assert.ok(relevance({ title: 'Automating invoice reminders', body: '' }, 'automate invoices') >= 0.9);
  assert.ok(relevance({ title: 'Fix typo in README', body: '' }, 'automate invoices') < 0.5);
  const mk = (id, title, source, q = 'automate invoices') => ({ id, source, kind: 'discussion', theme: 'business_automation', query: q, title, body: '', url: `https://e/${id}`, createdAt: '2026-12-01' });
  const adapter = { name: 'a', search: async () => ({ items: [mk('1', 'Fix typo in README', 'github'), mk('2', 'Automate invoices', 'github'), mk('3', 'Automate invoices', 'hackernews')] }) };
  const { items, report } = await new ResearchClient({ adapters: [adapter] }).search({ queries: [] });
  assert.deepEqual(items.map((i) => i.id).sort(), ['2', '3']);
  assert.equal(report[0].filteredIrrelevant, 1);
});

test('official Hacker News adapter uses only the Firebase API, fetches a bounded number of items, and matches locally', async () => {
  const story = (id, title, time) => ({ id, type: 'story', title, text: '', time, score: 12, descendants: 5 });
  const t = NOW.getTime() / 1000 - 3600;
  const f = recorder((url) => {
    if (url.endsWith('askstories.json')) return res([1, 2, 3, 4, 5]);
    const id = Number(url.match(/item\/(\d+)/)[1]);
    return res(story(id, id === 1 ? 'Ask HN: how do you automate invoices?' : 'Ask HN: favourite keyboard?', t));
  });
  const out = await new HackerNewsAdapter({ fetchImpl: f, maxItems: 3 }).search({ queries: [{ theme: 'business_automation', q: 'automate invoices' }], now: NOW });
  assert.equal(f.calls.length, 1 + 3);
  assert.ok(f.calls.every((c) => c.startsWith('https://hacker-news.firebaseio.com/v0/')));
  assert.deepEqual(out.items.map((i) => i.id), ['1']);
});

test('CFPB requests use documented parameters and never ask for narratives', async () => {
  const f = recorder(() => res({ hits: { total: { value: 7 }, hits: [] } }));
  const out = await new CfpbAdapter({ fetchImpl: f }).search({ queries: [{ theme: 'consumer_problems', q: 'debt collector' }], now: NOW });
  const url = new URL(f.calls[0]);
  assert.equal(url.searchParams.get('field'), 'all');
  assert.equal(url.searchParams.get('no_aggs'), 'true');
  assert.ok(!f.calls[0].includes('narrative'));
  assert.deepEqual(out.queryTotals, [{ source: 'cfpb', query: 'debt collector', totalMatches: 7 }]);
});

test('default research client has no opt-in sources; they enable only by explicit environment flag', () => {
  const names = (env) => createResearchClientFromEnv(env).adapters.map((a) => a.name);
  const def = names({});
  assert.ok(!def.includes('stackexchange') && !def.includes('hackernews_algolia'));
  assert.ok(def.includes('hackernews') && def.includes('cfpb'));
  const opt = names({ STACKEXCHANGE_ENABLED: '1', HN_ALGOLIA_ENABLED: '1' });
  assert.ok(opt.includes('stackexchange') && opt.includes('hackernews_algolia'));
});

test('RSS: the limit applies to matching items, not to the first entries read (regression: live run with limit 3 returned 0)', async () => {
  const { GovRssAdapter } = await import('../src/integrations/research/rss.js');
  const entry = (n, t) => `<item><title>${t}</title><link>https://www.ftc.gov/n/${n}</link><description>x</description></item>`;
  const xml = `<rss><channel>${[1, 2, 3, 4, 5].map((n) => entry(n, 'Unrelated notice ' + n)).join('')}${entry(6, 'Debt collector sweep announced')}</channel></rss>`;
  const a = new GovRssAdapter({ fetchImpl: recorder(() => ({ status: 200, ok: true, headers: { get: () => null }, body: bytes(xml) })), feeds: [{ name: 'f', url: 'https://www.ftc.gov/feeds/x.xml' }] });
  const out = await a.search({ queries: [{ theme: 'consumer_problems', q: 'debt collector' }], limit: 3 });
  assert.equal(out.items.length, 1);
  assert.equal(out.diagnostics.entriesParsed, 6);
});

test('integration: unsafe links are skipped and counted, complaints are counted as complaints, and reported keys exclude both', async () => {
  const threads = [
    T('1', { theme: 'business_automation', title: 'Ask HN: is there a way to automate invoice reminders?' }),
    T('2', { theme: 'business_automation', title: 'Ask HN: is there a way to automate invoice reminders?', url: 'http://insecure.example/x' }),
    T('3', { theme: 'business_automation', title: 'Ask HN: is there a way to automate invoice reminders?', url: 'javascript:alert(1)' }),
    null,
    complaint('z', 'Debt collection: X'),
  ];
  const env = await worker().execute({ taskId: 'R-9', type: 'research', input: { mode: 'opportunity', threads } });
  assert.equal(env.status, 'completed', JSON.stringify(env.manualReview));
  assert.equal(env.result.unsafeOrMalformedSkipped, 3);
  assert.equal(env.result.complaintsAggregatedOnly, 1);
  assert.equal(env.result.newFindingKeys.length, 1);
});

test('relevance filtering preserves fallback and a relevant copy of a duplicate URL', async () => {
  const url = 'https://example.org/shared';
  const first = { name: 'first', search: async () => ({ items: [
    T('1', { url, query: 'automate invoices', title: 'Fix a typo in the README' }),
  ] }) };
  const second = { name: 'second', search: async () => ({ items: [
    T('2', { url, query: 'automate invoices', title: 'Automate invoices' }),
  ] }) };
  for (const mode of ['first_success', 'merge']) {
    const { items, report } = await new ResearchClient({ adapters: [first, second], mode }).search({ queries: [] });
    assert.deepEqual(items.map(({ id }) => id), ['2']);
    assert.equal(report.find(({ adapter }) => adapter === 'first').filteredIrrelevant, 1);
  }
});

test('CFPB aborts a stalled probe, exposes timeout, and falls through without retrying', async () => {
  let calls = 0;
  let aborted = false;
  const cfpb = new CfpbAdapter({
    timeoutMs: 25,
    fetchImpl: async (_url, { signal }) => {
      calls += 1;
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(signal.reason);
        }, { once: true });
      });
    },
  });
  const alternative = { name: 'alternative', search: async () => ({ items: [
    T('fallback', { title: 'Debt collector enforcement', query: 'debt collector' }),
  ] }) };
  const { items, report } = await new ResearchClient({
    adapters: [cfpb, alternative], mode: 'first_success',
  }).search({ queries: [{ theme: 'consumer_problems', q: 'debt collector' }], now: NOW });
  assert.equal(calls, 1);
  assert.equal(aborted, true);
  assert.deepEqual(items.map(({ id }) => id), ['fallback']);
  assert.deepEqual(report.find(({ adapter }) => adapter === 'cfpb'), {
    adapter: 'cfpb', status: 'failed', code: 'timeout', transient: true, retryAfterMs: null,
  });
});

test('government RSS and Atom retain relevant articles through the merged client', async () => {
  const { GovRssAdapter } = await import('../src/integrations/research/rss.js');
  const rss = `<rss><channel><item><title>Unrelated holiday closure</title><link>https://www.ftc.gov/holiday</link></item>
    <item><title><![CDATA[Debt collector enforcement]]></title><link>https://www.ftc.gov/debt</link>
    <description>FTC &amp; partners address deceptive notices.</description>
    <pubDate>Wed, 02 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Debt collector rule</title>
    <link rel="self" href="https://www.ftc.gov/atom/entry"/>
    <link rel='alternate' href='https://www.ftc.gov/rule'/>
    <summary>Consumer protection update</summary><updated>2026-12-03T10:00:00Z</updated></entry></feed>`;
  const adapter = new GovRssAdapter({
    feeds: [{ name: 'rss', url: 'https://www.ftc.gov/rss' }, { name: 'atom', url: 'https://www.ftc.gov/atom' }],
    fetchImpl: async (url) => new Response(String(url).endsWith('/rss') ? rss : atom),
  });
  const queries = [{ theme: 'consumer_problems', q: 'debt collector' }];
  const parsed = await adapter.search({ queries, limit: 1 });
  assert.deepEqual(parsed.diagnostics, { feedsRead: 2, entriesParsed: 3, kept: 2 });
  const { items } = await new ResearchClient({ adapters: [adapter] }).search({ queries, limit: 1 });
  assert.deepEqual(items.map(({ url, createdAt }) => [url, createdAt]), [
    ['https://www.ftc.gov/rule', '2026-12-03T10:00:00.000Z'],
    ['https://www.ftc.gov/debt', '2026-12-02T10:00:00.000Z'],
  ]);
  assert.equal(items.find(({ url }) => url.endsWith('/debt')).body, 'FTC & partners address deceptive notices.');
});
