import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryCrm } from '../src/integrations/crm.js';
import { FulfillmentWorker } from '../src/workers/fulfillmentWorker.js';

test('successful payment delivers an access code and sets an 11-month renewal date', () => {
  const crm = new InMemoryCrm();
  const worker = new FulfillmentWorker({ crm });

  const result = worker.handle({
    status: 'succeeded',
    type: 'checkout.session.completed',
    productId: 'liheap-doc-explainer',
    customerEmail: 'buyer@example.com',
    amountCents: 1900,
    transactionId: 'txn_1',
  });

  assert.equal(result.status, 'fulfilled');
  assert.ok(result.accessCode);
  assert.equal(result.license.status, 'active');

  const purchased = new Date(result.license.purchasedAt);
  const expires = new Date(result.license.expiresAt);
  const monthsApart = (expires.getFullYear() - purchased.getFullYear()) * 12 + (expires.getMonth() - purchased.getMonth());
  assert.equal(monthsApart, 11);
});

test('declined payment delivers nothing and logs the failure', () => {
  const crm = new InMemoryCrm();
  const worker = new FulfillmentWorker({ crm });

  const result = worker.handle({
    status: 'failed',
    type: 'payment_intent.payment_failed',
    productId: 'liheap-doc-explainer',
    customerEmail: 'buyer@example.com',
    transactionId: 'txn_2',
  });

  assert.equal(result.status, 'declined');
  assert.equal(result.flaggedForManualFollowUp, false);
  assert.equal(crm.licenses.size, 0);
});

test('a second decline for the same lead+product is flagged for manual follow-up', () => {
  const crm = new InMemoryCrm();
  const worker = new FulfillmentWorker({ crm });
  const event = {
    status: 'failed',
    type: 'payment_intent.payment_failed',
    productId: 'liheap-doc-explainer',
    customerEmail: 'buyer@example.com',
    transactionId: 'txn_3',
  };

  worker.handle(event);
  const second = worker.handle({ ...event, transactionId: 'txn_4' });

  assert.equal(second.flaggedForManualFollowUp, true);
});
