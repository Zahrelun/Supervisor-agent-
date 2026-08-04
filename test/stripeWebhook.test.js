import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyStripeSignature, parseStripeEvent } from '../src/integrations/stripeWebhook.js';

function sign(rawBody, secret, timestamp) {
  const hmac = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return `t=${timestamp},v1=${hmac}`;
}

test('accepts a correctly signed payload within tolerance', () => {
  const secret = 'whsec_test';
  const rawBody = JSON.stringify({ id: 'evt_1', type: 'payment_intent.succeeded' });
  const now = Math.floor(Date.now() / 1000);
  const header = sign(rawBody, secret, now);

  assert.equal(verifyStripeSignature(rawBody, header, secret, { now }), true);
});

test('rejects a payload signed with the wrong secret', () => {
  const rawBody = JSON.stringify({ id: 'evt_1' });
  const now = Math.floor(Date.now() / 1000);
  const header = sign(rawBody, 'whsec_wrong', now);

  assert.equal(verifyStripeSignature(rawBody, header, 'whsec_test', { now }), false);
});

test('rejects a payload outside the timestamp tolerance (replay protection)', () => {
  const secret = 'whsec_test';
  const rawBody = JSON.stringify({ id: 'evt_1' });
  const staleTimestamp = Math.floor(Date.now() / 1000) - 10_000;
  const header = sign(rawBody, secret, staleTimestamp);

  assert.equal(verifyStripeSignature(rawBody, header, secret), false);
});

test('parses a checkout.session.completed event into fulfillment fields', () => {
  const rawBody = JSON.stringify({
    id: 'evt_2',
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

  const event = parseStripeEvent(rawBody);
  assert.equal(event.status, 'succeeded');
  assert.equal(event.productId, 'liheap-doc-explainer');
  assert.equal(event.customerEmail, 'buyer@example.com');
  assert.equal(event.amountCents, 1900);
});
