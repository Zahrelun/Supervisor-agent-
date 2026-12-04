import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Verifies a Stripe webhook signature without pulling in the Stripe SDK.
 * Implements Stripe's documented scheme: the `Stripe-Signature` header
 * contains `t=<timestamp>,v1=<hmac>`, where the hmac is
 * HMAC-SHA256(secret, `${timestamp}.${rawBody}`) in hex.
 *
 * @param {string} rawBody - the exact, unparsed request body
 * @param {string} signatureHeader - the Stripe-Signature header value
 * @param {string} secret - the webhook signing secret
 * @param {{ toleranceSeconds?: number, now?: number }} [options]
 * @returns {boolean}
 */
export function verifyStripeSignature(rawBody, signatureHeader, secret, options = {}) {
  if (!rawBody || !signatureHeader || !secret) return false;
  const toleranceSeconds = options.toleranceSeconds ?? 300;
  const now = options.now ?? Math.floor(Date.now() / 1000);

  const parts = Object.fromEntries(
    signatureHeader.split(',').map((pair) => {
      const [key, value] = pair.split('=');
      return [key, value];
    }),
  );

  if (!parts.t || !parts.v1) return false;

  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > toleranceSeconds) return false;

  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  const actualBuf = Buffer.from(parts.v1, 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;

  return timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Normalizes a Stripe event payload into the fields the fulfillment worker
 * needs. Only the event shapes fulfillment cares about are handled.
 */
export function parseStripeEvent(rawBody) {
  const event = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody;
  const obj = event?.data?.object ?? {};

  const succeeded = event.type === 'checkout.session.completed' || event.type === 'payment_intent.succeeded';
  const failed = event.type === 'payment_intent.payment_failed' || event.type === 'charge.failed';

  return {
    eventId: event.id,
    livemode: event.livemode === true,
    type: event.type,
    status: succeeded ? 'succeeded' : failed ? 'failed' : 'unknown',
    productId: obj.metadata?.product_id ?? null,
    customerEmail: obj.customer_details?.email ?? obj.receipt_email ?? obj.metadata?.email ?? null,
    amountCents: obj.amount_total ?? obj.amount ?? null,
    transactionId: obj.id ?? event.id,
  };
}
