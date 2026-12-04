import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Orchestrator } from '../src/orchestrator/orchestrator.js';
import { InMemoryCrm } from '../src/integrations/crm.js';
import { InMemoryNotionLogger } from '../src/integrations/notionLogger.js';
import { InMemoryRedditClient } from '../src/integrations/redditClient.js';
import { InMemoryEmailSender } from '../src/integrations/emailSender.js';

function makeOrchestrator(overrides = {}) {
  return new Orchestrator({
    crm: new InMemoryCrm(),
    notionLogger: new InMemoryNotionLogger(),
    redditClient: new InMemoryRedditClient({}),
    emailSender: new InMemoryEmailSender(),
    ...overrides,
  });
}

test('a form lead flows supervisor -> classifier -> email writer -> draft only, and logs each step', async () => {
  const orchestrator = makeOrchestrator();

  const result = await orchestrator.handleLead({
    id: 'lead-1',
    source: 'form',
    email: 'renter@example.com',
    fields: { message: 'Denied LIHEAP, confused about the documentation they want.' },
    receivedAt: new Date().toISOString(),
  });

  assert.equal(result.status, 'email_draft');
  assert.equal(result.emailDraft.to, 'renter@example.com');
  assert.equal(result.sendResult, undefined);
  assert.equal(orchestrator.emailSender.sent.length, 0, 'draft-only policy: nothing is sent');

  const kinds = orchestrator.notionLogger.entries.map((e) => e.kind);
  assert.ok(kinds.includes('lead'));
  assert.ok(kinds.includes('email'));
});

test('leads that cannot be matched to a product are flagged, not sent', async () => {
  const orchestrator = makeOrchestrator();

  const result = await orchestrator.handleLead({
    id: 'lead-2',
    source: 'form',
    email: 'unsure@example.com',
    fields: { message: 'not sure what kind of problem this is' },
    receivedAt: new Date().toISOString(),
  });

  assert.equal(result.status, 'flag_for_manual_review');
  assert.equal(orchestrator.emailSender.sent.length, 0);
});

test('a Stripe webhook bypasses the supervisor entirely and fulfills directly', async () => {
  const secret = 'whsec_test';
  const orchestrator = makeOrchestrator({ stripeWebhookSecret: secret });

  const rawBody = JSON.stringify({
    id: 'evt_1',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_1',
        amount_total: 1900,
        customer_details: { email: 'buyer@example.com' },
        metadata: { product_id: 'liheap-doc-explainer' },
      },
    },
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const hmac = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const signatureHeader = `t=${timestamp},v1=${hmac}`;

  const result = await orchestrator.handleStripeWebhook({ rawBody, signatureHeader });

  assert.equal(result.status, 'fulfilled');
  assert.ok(orchestrator.crm.listLicenses().length === 1);
  assert.ok(orchestrator.notionLogger.entries.some((e) => e.kind === 'fulfillment'));
});

test('an invalid Stripe signature is rejected before fulfillment runs', async () => {
  const orchestrator = makeOrchestrator({ stripeWebhookSecret: 'whsec_test' });
  const result = await orchestrator.handleStripeWebhook({
    rawBody: '{}',
    signatureHeader: 't=1,v1=deadbeef',
  });
  assert.equal(result.status, 'invalid_signature');
  assert.equal(orchestrator.crm.listLicenses().length, 0);
});

test('the renewal sweep logs to notion even with nothing to renew', async () => {
  const orchestrator = makeOrchestrator();
  const result = await orchestrator.runRenewalSweep();
  assert.deepEqual(result.thirtyDayNotices, []);
  assert.ok(orchestrator.notionLogger.entries.some((e) => e.kind === 'renewal'));
});
