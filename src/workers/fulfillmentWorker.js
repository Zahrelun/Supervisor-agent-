import { randomBytes } from 'node:crypto';
import { findProductById } from '../config/products.js';

const LICENSE_TERM_MONTHS = 11;

function generateAccessCode() {
  return randomBytes(8).toString('hex').toUpperCase();
}

function addMonths(date, months) {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

/**
 * Worker 3: the only worker triggered directly by Stripe, and the most
 * automated worker in the system. Fires on successful payment with no
 * supervisor routing. If it breaks, money is being collected with
 * nothing delivered — so failures here should be loud.
 */
export class FulfillmentWorker {
  /**
   * @param {{ crm: import('../integrations/crm.js').InMemoryCrm }} deps
   */
  constructor({ crm }) {
    this.crm = crm;
  }

  /**
   * @param {ReturnType<typeof import('../integrations/stripeWebhook.js').parseStripeEvent>} stripeEvent
   */
  handle(stripeEvent) {
    if (stripeEvent.status === 'failed') {
      return this.handleFailure(stripeEvent);
    }
    if (stripeEvent.status === 'succeeded') {
      return this.handleSuccess(stripeEvent);
    }
    return {
      status: 'ignored',
      reason: `unrecognized stripe event type: ${stripeEvent.type}`,
    };
  }

  handleSuccess(stripeEvent) {
    const product = findProductById(stripeEvent.productId);
    const now = new Date();
    const renewalDate = addMonths(now, LICENSE_TERM_MONTHS);
    const accessCode = generateAccessCode();

    const license = this.crm.upsertLicense({
      id: `${stripeEvent.customerEmail}:${stripeEvent.productId}`,
      email: stripeEvent.customerEmail,
      productId: stripeEvent.productId,
      accessCode,
      status: 'active',
      purchasedAt: now.toISOString(),
      expiresAt: renewalDate.toISOString(),
    });

    this.crm.recordTransaction({
      transactionId: stripeEvent.transactionId,
      email: stripeEvent.customerEmail,
      productId: stripeEvent.productId,
      amountCents: stripeEvent.amountCents,
      status: 'succeeded',
    });

    return {
      status: 'fulfilled',
      accessCode,
      guideLink: product ? `https://unboundstatus.com/products/${product.id}` : null,
      renewalDate: renewalDate.toISOString(),
      license,
    };
  }

  handleFailure(stripeEvent) {
    const isRepeat = this.crm.hasPriorFailedAttempt(stripeEvent.customerEmail, stripeEvent.productId);

    this.crm.recordFailedPayment({
      transactionId: stripeEvent.transactionId,
      email: stripeEvent.customerEmail,
      productId: stripeEvent.productId,
    });

    return {
      status: 'declined',
      flaggedForManualFollowUp: isRepeat,
      email: stripeEvent.customerEmail,
      productId: stripeEvent.productId,
    };
  }
}
