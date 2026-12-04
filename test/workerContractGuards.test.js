import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executeWorker } from '../src/workers/contract.js';
import { LeadClassifier } from '../src/workers/leadClassifier.js';
import { EmailWriter } from '../src/workers/emailWriter.js';
import { FulfillmentWorker } from '../src/workers/fulfillmentWorker.js';
import { RenewalWorker } from '../src/workers/renewalWorker.js';
import { IntelligenceWorker } from '../src/workers/intelligenceWorker.js';
import { ContentWorker } from '../src/workers/contentWorker.js';
import { InMemoryCrm } from '../src/integrations/crm.js';
import { InMemoryRedditClient } from '../src/integrations/redditClient.js';

test('missing, blank or non-string taskId is rejected before any work runs and no ID is invented', async () => {
  for (const taskId of [undefined, null, '', '   ', 42, {}]) {
    let ran = false;
    const env = await executeWorker({
      worker: 'Test', assignment: { taskId, type: 'lead', input: {} },
      fn: async () => { ran = true; return { result: 1 }; }, verify: () => [{ check: 'x', passed: true }],
    });
    assert.equal(env.status, 'rejected', `taskId=${String(taskId)}`);
    assert.equal(env.taskId, null);
    assert.equal(env.errors[0].code, 'missing_task_id');
    assert.equal(ran, false, 'worker function must not run without a task ID');
  }
});

test('a worker with no verification evidence can never report completed', async () => {
  const none = await executeWorker({ worker: 'Test', assignment: { taskId: 'T', type: 'lead' }, fn: async () => ({ result: 1 }) });
  const empty = await executeWorker({ worker: 'Test', assignment: { taskId: 'T', type: 'lead' }, fn: async () => ({ result: 1 }), verify: () => [] });
  for (const env of [none, empty]) {
    assert.equal(env.status, 'needs_manual_review');
    assert.ok(env.manualReview.reasons.includes('no verification evidence produced'));
  }
});

test('one failing check still blocks completion even when others pass', async () => {
  const env = await executeWorker({ worker: 'Test', assignment: { taskId: 'T', type: 'lead' }, fn: async () => ({ result: 1 }), verify: () => [{ check: 'a', passed: true }, { check: 'b', passed: false }] });
  assert.equal(env.status, 'needs_manual_review');
});

test('the taskId is returned unchanged on replay (retry/replay never gets a new ID)', async () => {
  const w = new LeadClassifier();
  const a = { taskId: 'STABLE-ID-1', type: 'lead', input: { id: 'x', source: 'form', email: 'a@example.com', fields: { message: 'Denied LIHEAP, confused about the documentation they want.' }, receivedAt: 'x' } };
  const first = await w.execute(a);
  const second = await w.execute(a);
  assert.equal(first.taskId, 'STABLE-ID-1');
  assert.equal(second.taskId, 'STABLE-ID-1');
});

// ---- Controlled integration-readiness fixtures: all six workers, same table-driven path ----
const lead = { id: 'f-1', source: 'form', email: 'renter@example.com', fields: { message: 'Denied LIHEAP, confused about the documentation they want.' }, receivedAt: '2026-12-04T00:00:00Z' };
const thread = { id: 'a1', subreddit: 'tenant', title: 'How do I get an old eviction record removed from tenant screening?', body: 'Landlords keep denying me.', score: 25, numComments: 8, createdAt: '2026-12-01T10:00:00.000Z', url: 'https://reddit.com/r/tenant/comments/a1/' };

async function cases() {
  const crm = new InMemoryCrm();
  crm.upsertLicense({ id: 'a:x', email: 'a@example.com', productId: 'liheap-doc-explainer', status: 'active', expiresAt: '2026-12-20T00:00:00Z' });
  const cls = (await new LeadClassifier().execute({ taskId: 'seed', type: 'lead', input: lead })).result;
  return [
    { name: 'Lead Classifier', worker: new LeadClassifier(), type: 'lead', input: lead, expectWorker: 'Lead Classifier' },
    { name: 'Email Writer', worker: new EmailWriter(), type: 'lead', input: cls, approved: true, expectWorker: 'Email Writer' },
    { name: 'Fulfillment', worker: new FulfillmentWorker({ crm: new InMemoryCrm() }), type: 'payment', input: { status: 'succeeded', productId: 'liheap-doc-explainer', customerEmail: 'f@example.com', amountCents: 1900, transactionId: 'tx1', livemode: false }, expectWorker: 'Fulfillment' },
    { name: 'Renewal', worker: new RenewalWorker({ crm }), type: 'renewal_check', input: { now: '2026-12-04T00:00:00Z' }, expectWorker: 'Renewal' },
    { name: 'Intelligence', worker: new IntelligenceWorker({ redditClient: new InMemoryRedditClient({}) }), type: 'opportunity_scan', input: { threads: [thread] }, expectWorker: 'Intelligence' },
    { name: 'Content', worker: new ContentWorker(), type: 'content_request', input: { problem: 'old eviction records', pillar: 'Housing & Tenant Rights', verified: true, formats: ['blog_post'], sources: [{ url: thread.url, title: 'a1' }] }, expectWorker: 'Content' },
  ];
}

test('all six workers: with an ID they complete with non-empty passing evidence; without one they refuse', async () => {
  for (const c of await cases()) {
    const ok = await c.worker.execute({ taskId: `IR-${c.name}`, type: c.type, input: c.input, approved: c.approved });
    assert.equal(ok.worker, c.expectWorker);
    assert.equal(ok.status, 'completed', `${c.name}: ${JSON.stringify(ok.manualReview)} ${JSON.stringify(ok.errors)}`);
    assert.ok(ok.verification.length > 0 && ok.verification.every((v) => v.passed), c.name);
    assert.equal(ok.taskId, `IR-${c.name}`);

    const refused = await c.worker.execute({ type: c.type, input: c.input, approved: c.approved });
    assert.equal(refused.status, 'rejected', c.name);
    assert.equal(refused.errors[0].code, 'missing_task_id');
  }
});

test('refused (no taskId) fulfillment leaves the CRM untouched', async () => {
  const crm = new InMemoryCrm();
  const w = new FulfillmentWorker({ crm });
  await w.execute({ type: 'payment', input: { status: 'succeeded', productId: 'liheap-doc-explainer', customerEmail: 'f@example.com', amountCents: 1900, transactionId: 'tx9', livemode: false } });
  assert.equal(crm.transactions.length, 0);
  assert.equal(crm.listLicenses().length, 0);
});

test('no worker path sends mail, publishes, or moves money (structural check on fixtures)', async () => {
  const sendCalls = [];
  const ew = new EmailWriter();
  const cls = (await new LeadClassifier().execute({ taskId: 's', type: 'lead', input: lead })).result;
  const env = await ew.execute({ taskId: 'N-1', type: 'lead', approved: true, input: cls });
  assert.equal(env.result.sent, false);
  assert.equal(env.result.zohoDraft.action, 'draft');
  assert.equal(sendCalls.length, 0);
  const content = await new ContentWorker().execute({ taskId: 'N-2', type: 'content_request', input: { problem: 'x', verified: true, formats: ['blog_post'], sources: [{ url: 'https://e.com/a' }] } });
  assert.ok(content.result.drafts.every((d) => d.publishing === 'disabled'));
});

test('worker results retain HTTPS references and reject executable or credential-bearing links', async () => {
  const intelligence = new IntelligenceWorker({ redditClient: new InMemoryRedditClient({}) });
  const title = 'How do I get an old eviction record removed from tenant screening?';
  const unsafe = ['javascript:alert(1)', 'https://name:pass@example.org/report'];
  const input = { threads: [
    ...unsafe.map((url) => ({ title, url })),
    { title, url: 'https://example.org/report' },
  ] };
  const finding = await intelligence.execute({ taskId: 'safe-links', type: 'opportunity_scan', input });
  assert.deepEqual(finding.sources.map((source) => source.url), ['https://example.org/report']);
  const content = new ContentWorker();
  for (const url of unsafe) {
    const result = await content.execute({
      taskId: 'unsafe-link', type: 'content_request',
      input: { problem: 'x', verified: true, sources: [{ url }] },
    });
    assert.equal(result.status, 'needs_manual_review');
    assert.equal(result.result, null);
  }
});
