import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HackerNewsAlgoliaAdapter as HackerNewsAdapter } from '../src/integrations/research/hackerNews.js';
import { StackExchangeAdapter } from '../src/integrations/research/stackExchange.js';
import { CfpbAdapter } from '../src/integrations/research/cfpb.js';
import { FederalRegisterAdapter } from '../src/integrations/research/federalRegister.js';
import { GitHubAdapter } from '../src/integrations/research/github.js';
import { GovRssAdapter, parseFeed } from '../src/integrations/research/rss.js';
import { ResearchClient } from '../src/integrations/research/researchClient.js';
import { SourceError, getJson } from '../src/integrations/research/http.js';
import { IntelligenceWorker } from '../src/workers/intelligenceWorker.js';

const NOW = new Date('2026-12-04T12:00:00Z');
const res = (body, { status = 200, headers = {} } = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
const recorder = (handler) => { const calls = []; const fn = async (url, opts) => { calls.push({ url: String(url), opts }); return handler(String(url), opts); }; fn.calls = calls; return fn; };
const q = (theme, text) => ({ theme, q: text });

// Fixtures follow each provider's documented response shape. They are NOT recordings of live responses (except where the docs say so).
const hnBody = { hits: [{ objectID: '4242', title: 'Ask HN: how do I automate invoices for a small shop?', story_text: '<p>Looking for a tool</p>', points: 31, num_comments: 12, created_at: '2026-12-02T09:00:00.000Z' }] };
const seBody = { items: [{ question_id: 77, title: 'How do I dispute an eviction record? &amp; tenant screening', body: '<p>Need help with the <b>record</b></p>', link: 'https://money.stackexchange.com/questions/77', score: 5, answer_count: 4, creation_date: 1796000000 }], backoff: 0, quota_remaining: 250 };
const cfpbBody = { hits: { hits: [{ _id: '999', _source: { complaint_id: '999', product: 'Debt collection', issue: 'Attempts to collect debt not owed', complaint_what_happened: 'A collector keeps calling about a debt that was reversed.', date_received: '2026-12-01' } }] } };
const frBody = { results: [{ document_number: '2026-1', title: 'Debt Collection Practices Rule', abstract: 'New <i>rule</i> on collectors.', html_url: 'https://www.federalregister.gov/d/2026-1', publication_date: '2026-12-01', type: 'Rule', agencies: [{ name: 'Consumer Financial Protection Bureau' }] }] };
const ghBody = { items: [{ id: 5, title: 'Feature request: is there a way to automate invoice reminders?', body: 'We would pay for this.', html_url: 'https://github.com/o/r/issues/5', created_at: '2026-12-03T00:00:00Z', comments: 4, reactions: { total_count: 12 }, user: { login: 'someone' } }] };
const rssXml = `<?xml version="1.0"?><rss><channel><item><title><![CDATA[FTC acts on debt collector scheme]]></title><link>https://www.ftc.gov/news/1</link><description>Debt collectors &amp; fake notices</description><pubDate>Wed, 02 Dec 2026 10:00:00 GMT</pubDate></item><item><title>Unrelated holiday notice</title><link>https://www.ftc.gov/news/2</link><description>Office closed</description></item></channel></rss>`;

test('each adapter normalizes its documented response shape and hits only its documented endpoint', async () => {
  const cases = [
    [new HackerNewsAdapter({ fetchImpl: recorder(() => res(hnBody)) }), q('business_automation', 'automate invoices'), 'hn.algolia.com', 'discussion'],
    [new StackExchangeAdapter({ fetchImpl: recorder(() => res(seBody)), sites: ['money'], now: () => NOW }), q('consumer_problems', 'eviction record'), 'api.stackexchange.com', 'discussion'],
    [new CfpbAdapter({ fetchImpl: recorder(() => res(cfpbBody)) }), q('consumer_problems', 'debt collector'), 'consumerfinance.gov', 'complaint'],
    [new FederalRegisterAdapter({ fetchImpl: recorder(() => res(frBody)) }), q('consumer_problems', 'debt collection'), 'federalregister.gov', 'regulatory'],
    [new GitHubAdapter({ fetchImpl: recorder(() => res(ghBody)) }), q('business_automation', 'automate invoices'), 'api.github.com', 'repo_issue'],
    [new GovRssAdapter({ fetchImpl: recorder(() => res(rssXml)), feeds: [{ name: 'ftc', url: 'https://www.ftc.gov/feeds/x.xml' }] }), q('consumer_problems', 'debt collector'), 'ftc.gov', 'news'],
  ];
  for (const [adapter, query, host, kind] of cases) {
    const { items } = await adapter.search({ queries: [query], now: NOW });
    assert.equal(items.length, 1, adapter.name);
    const it = items[0];
    assert.equal(it.source, adapter.name);
    assert.equal(it.kind, kind);
    if (kind === 'complaint') {
      // Anonymity by design: no link, no narrative, even though the fixture contains one.
      assert.equal(it.url, null);
      assert.equal(it.body, '');
      assert.ok(!JSON.stringify(it).includes('collector keeps calling'), 'narrative must not be retained');
      assert.ok(it.title && it.attribution);
    } else {
      assert.ok(it.title && it.url.startsWith('https://') && it.attribution, adapter.name);
    }
    for (const c of adapter.fetchImpl.calls) assert.ok(c.url.includes(host), `${adapter.name} called ${c.url}`);
    assert.equal(adapter.fetchImpl.calls[0].opts.headers['User-Agent'].includes('supervisor-agent-research'), true);
  }
});

test('adapters ignore queries outside their themes and make no request for them', async () => {
  const f = recorder(() => res(ghBody));
  const out = await new GitHubAdapter({ fetchImpl: f }).search({ queries: [q('consumer_problems', 'eviction record')], now: NOW });
  assert.equal(out.items.length, 0);
  assert.equal(f.calls.length, 0);
});

test('request budget: queries beyond maxQueries are skipped and reported, not sent', async () => {
  const f = recorder(() => res(hnBody));
  const queries = Array.from({ length: 5 }, (_, i) => q('business_automation', `topic ${i}`));
  const out = await new HackerNewsAdapter({ fetchImpl: f, maxQueries: 2 }).search({ queries, now: NOW });
  assert.equal(f.calls.length, 2);
  assert.equal(out.skippedQueries, 3);
});

test('github adapter never keeps usernames and sends a token only when one is supplied', async () => {
  const f = recorder(() => res(ghBody));
  const noToken = await new GitHubAdapter({ fetchImpl: f }).search({ queries: [q('business_automation', 'x')], now: NOW });
  assert.equal(f.calls[0].opts.headers.Authorization, undefined);
  assert.equal(JSON.stringify(noToken.items).includes('someone'), false);
  const f2 = recorder(() => res(ghBody));
  await new GitHubAdapter({ fetchImpl: f2, token: 'tkn' }).search({ queries: [q('business_automation', 'x')], now: NOW });
  assert.equal(f2.calls[0].opts.headers.Authorization, 'Bearer tkn');
});

test('HTML in titles and bodies is stripped and entities decoded', async () => {
  const { items } = await new StackExchangeAdapter({ fetchImpl: recorder(() => res(seBody)), sites: ['money'], now: () => NOW }).search({ queries: [q('consumer_problems', 'x')], now: NOW });
  assert.equal(items[0].title, 'How do I dispute an eviction record? & tenant screening');
  assert.doesNotMatch(items[0].body, /<|>/);
});

test('Stack Exchange honors the API backoff field and a spent quota without calling the API again', async () => {
  const f = recorder(() => res({ ...seBody, backoff: 30 }));
  const a = new StackExchangeAdapter({ fetchImpl: f, sites: ['money'], now: () => NOW });
  await a.search({ queries: [q('consumer_problems', 'a')], now: NOW });
  await assert.rejects(() => a.search({ queries: [q('consumer_problems', 'b')], now: new Date(NOW.getTime() + 5000) }), (e) => e.code === 'rate_limited' && e.retryAfterMs > 0);
  assert.equal(f.calls.length, 1, 'no request while backing off');
  const spent = new StackExchangeAdapter({ fetchImpl: recorder(() => res({ ...seBody, quota_remaining: 0 })), sites: ['money'], now: () => NOW });
  await spent.search({ queries: [q('consumer_problems', 'a')], now: NOW });
  await assert.rejects(() => spent.search({ queries: [q('consumer_problems', 'b')], now: NOW }), (e) => e.code === 'quota_exhausted');
});

test('http errors are classified and never retried against another route (no bypass)', async () => {
  for (const [status, code, transient] of [[429, 'rate_limited', true], [503, 'rate_limited', true], [500, 'http_error', true], [403, 'http_error', false], [404, 'http_error', false]]) {
    const f = recorder(() => res('x', { status, headers: { 'retry-after': '7' } }));
    await assert.rejects(() => getJson('https://example.test/a', { fetchImpl: f }), (e) => e instanceof SourceError && e.code === code && e.transient === transient);
    assert.equal(f.calls.length, 1, `status ${status} must not be retried here`);
  }
  const f = recorder(() => res('x', { status: 429, headers: { 'retry-after': '7' } }));
  await assert.rejects(() => getJson('https://example.test/a', { fetchImpl: f }), (e) => e.retryAfterMs === 7000);
});

test('timeouts, network failures, bad JSON and oversized bodies surface as SourceError', async () => {
  const hang = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  await assert.rejects(() => getJson('https://example.test', { fetchImpl: hang, timeoutMs: 20 }), (e) => e.code === 'timeout');
  await assert.rejects(() => getJson('https://example.test', { fetchImpl: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } }), (e) => e.code === 'network' && /ENOTFOUND/.test(e.message));
  await assert.rejects(() => getJson('https://example.test', { fetchImpl: async () => res('<html>') }), (e) => e.code === 'bad_response');
  await assert.rejects(() => getJson('https://example.test', { fetchImpl: async () => res('x'.repeat(50)), maxBytes: 10 }), (e) => e.code === 'bad_response');
});

test('malformed provider payloads are bad_response, not silent empties', async () => {
  const bad = recorder(() => res({ unexpected: true }));
  await assert.rejects(() => new HackerNewsAdapter({ fetchImpl: bad }).search({ queries: [q('business_automation', 'x')], now: NOW }), (e) => e.code === 'bad_response');
  await assert.rejects(() => new CfpbAdapter({ fetchImpl: bad }).search({ queries: [q('consumer_problems', 'x')], now: NOW }), (e) => e.code === 'bad_response');
  await assert.rejects(() => new FederalRegisterAdapter({ fetchImpl: bad }).search({ queries: [q('consumer_problems', 'x')], now: NOW }), (e) => e.code === 'bad_response');
});

test('RSS parser handles CDATA, entities and filters by query words', async () => {
  assert.equal(parseFeed(rssXml).length, 2);
  const { items } = await new GovRssAdapter({ fetchImpl: recorder(() => res(rssXml)), feeds: [{ name: 'ftc', url: 'https://www.ftc.gov/feeds/x.xml' }] }).search({ queries: [q('consumer_problems', 'debt collector')] });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'FTC acts on debt collector scheme');
  assert.equal(items[0].createdAt, '2026-12-02T10:00:00.000Z');
});

const okAdapter = (name, items) => ({ name, search: async () => ({ items, skippedQueries: 0 }) });
const downAdapter = (name, err) => ({ name, search: async () => { throw err; } });
const item = (url, extra = {}) => ({ id: url, source: 'hackernews', kind: 'discussion', theme: 'business_automation', title: 'Ask HN: is there a way to automate invoices?', body: 'looking for a tool', url, createdAt: '2026-12-02T00:00:00Z', score: 20, numComments: 9, attribution: 'x', ...extra });

test('fallback (merge): one source down, the other still answers, and the report says which failed and why', async () => {
  const client = new ResearchClient({ adapters: [downAdapter('cfpb', new SourceError('rate_limited', 'HTTP 429', { transient: true, retryAfterMs: 60000 })), okAdapter('hackernews', [item('https://news.ycombinator.com/item?id=1')])] });
  const { items, report } = await client.search({ queries: [] });
  assert.equal(items.length, 1);
  assert.deepEqual(report.map((r) => [r.adapter, r.status]), [['cfpb', 'failed'], ['hackernews', 'ok']]);
  assert.equal(report[0].code, 'rate_limited');
  assert.equal(report[0].retryAfterMs, 60000);
});

test('fallback (first_success): falls through on error and on empty results, stops at first that returns items', async () => {
  const third = { name: 'third', calls: 0, search: async function () { this.calls += 1; return { items: [item('https://x/3')], skippedQueries: 0 }; } };
  const client = new ResearchClient({ mode: 'first_success', adapters: [downAdapter('a', new SourceError('timeout', 't', { transient: true })), okAdapter('b', []), okAdapter('c', [item('https://x/2')]), third] });
  const { items, report } = await client.search({ queries: [] });
  assert.deepEqual(items.map((i) => i.url), ['https://x/2']);
  assert.equal(third.calls, 0, 'later adapters are not called once one succeeds');
  assert.deepEqual(report.map((r) => r.status), ['failed', 'ok', 'ok']);
});

test('all sources down: client throws all_sources_failed with the per-source report', async () => {
  const client = new ResearchClient({ adapters: [downAdapter('a', new SourceError('network', 'dns', { transient: true })), downAdapter('b', new SourceError('http_error', 'HTTP 403'))] });
  await assert.rejects(() => client.search({ queries: [] }), (e) => e.code === 'all_sources_failed' && e.report.length === 2 && e.transient === false);
});

test('merge dedupes the same URL across sources', async () => {
  const same = 'https://example.com/shared';
  const { items } = await new ResearchClient({ adapters: [okAdapter('a', [item(same)]), okAdapter('b', [item(same, { source: 'github' })])] }).search({ queries: [] });
  assert.equal(items.length, 1);
});

test('Intelligence worker: completes through the remaining source when one is down, with the source report as evidence', async () => {
  const client = new ResearchClient({ adapters: [downAdapter('cfpb', new SourceError('rate_limited', 'HTTP 429', { transient: true })), okAdapter('hackernews', [item('https://news.ycombinator.com/item?id=1')])] });
  const env = await new IntelligenceWorker({ researchClient: client }).execute({ taskId: 'RS-1', type: 'opportunity_scan', input: { mode: 'opportunity' } });
  assert.equal(env.status, 'completed');
  assert.equal(env.result.sourceReport.find((s) => s.adapter === 'cfpb').status, 'failed');
  assert.ok(env.verification.some((v) => v.check === 'at least one research source answered' && v.passed));
  const opp = env.result.opportunities[0];
  assert.equal(opp.category, 'new_business_opportunity');
  assert.equal(opp.theme, 'business_automation');
  assert.equal(env.result.ownerReview.length, 1, 'unmatched opportunity goes to owner review, not discarded');
  assert.equal(opp.matchedProduct, null);
  assert.equal(opp.actionable, false, 'no matching product: owner decides, never auto-actionable');
  assert.equal(opp.source, 'hackernews');
});

test('Intelligence worker: every source down gives status failed, not an empty completed scan', async () => {
  const client = new ResearchClient({ adapters: [downAdapter('a', new SourceError('network', 'dns', { transient: true }))] });
  const env = await new IntelligenceWorker({ researchClient: client }).execute({ taskId: 'RS-2', type: 'opportunity_scan', input: {} });
  assert.equal(env.status, 'failed');
  assert.equal(env.errors[0].code, 'all_sources_failed');
  assert.equal(env.result.scannedThreads, 0);
  assert.deepEqual(env.result.sourceReport.map(({ adapter, status, code }) => ({ adapter, status, code })),
    [{ adapter: 'a', status: 'failed', code: 'network' }]);
});

test('official government sources rate medium credibility; an unknown https host does not', async () => {
  const worker = new IntelligenceWorker({ researchClient: new ResearchClient({ adapters: [okAdapter('x', [])] }) });
  const gov = await worker.execute({ taskId: 'RS-3', type: 'problem_scan', input: { mode: 'opportunity', threads: [item('https://www.consumerfinance.gov/c/1', { source: 'cfpb', kind: 'regulatory', theme: 'consumer_problems', title: 'How do I fix a reversed payment? eviction record', body: 'need help with an eviction record', score: 0, numComments: 0 })] } });
  assert.equal(gov.result.opportunities[0].sourceCredibility.level, 'medium');
  const unknown = await worker.execute({ taskId: 'RS-4', type: 'problem_scan', input: { mode: 'opportunity', threads: [item('https://random.example/a', { source: 'blogspam', score: 0, numComments: 0, createdAt: null })] } });
  assert.equal(unknown.result.opportunities[0].sourceCredibility.level, 'low');
});

test('Intelligence worker requires at least one source and still supports Reddit as an optional source', async () => {
  assert.throws(() => new IntelligenceWorker({}), /needs a researchClient or redditClient/);
  const env = await new IntelligenceWorker({ redditClient: { scan: async () => [] } }).execute({ taskId: 'RS-5', type: 'opportunity_scan', input: {} });
  assert.equal(env.status, 'needs_manual_review');
});

test('research requests keep timeouts and byte caps active while streaming, and refuse redirects', async () => {
  let dnsRequest;
  const oversized = () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(8));
      controller.enqueue(new Uint8Array(8));
    },
  }));
  await assert.rejects(() => getJson('https://example.test', {
    fetchImpl: async (url, opts) => { dnsRequest = opts; return oversized(); },
    maxBytes: 12,
  }), (error) => error.code === 'bad_response');
  assert.equal(dnsRequest.redirect, 'error');

  await assert.rejects(() => getJson('https://example.test', {
    timeoutMs: 25,
    fetchImpl: async (url, { signal }) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(1));
        signal.addEventListener('abort', () => controller.error(new Error('provider body stalled')));
      },
    })),
  }), (error) => error.code === 'timeout' && !error.message.includes('provider body'));
});
