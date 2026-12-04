import { randomBytes } from 'node:crypto';
import { findProductById } from '../config/products.js';
import { executeWorker, WORKER_IDS } from './contract.js';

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
  constructor({ crm, productionApproved = false }) {
    this.crm = crm;
    // Fixtures only until the owner approves production fulfillment.
    this.productionApproved = productionApproved;
  }

  /** Validates payment + product data without touching the CRM. Returns a list of problems. */
  validate(stripeEvent) {
    const problems = [];
    const product = findProductById(stripeEvent.productId);
    if (!product) problems.push(`unknown product: ${stripeEvent.productId}`);
    if (!stripeEvent.customerEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(stripeEvent.customerEmail)) problems.push('missing or invalid customer email');
    if (!stripeEvent.transactionId) problems.push('missing transaction id');
    if (product && stripeEvent.amountCents != null && stripeEvent.amountCents !== product.priceCents) {
      problems.push(`amount ${stripeEvent.amountCents} does not match product price ${product.priceCents}`);
    }
    return problems;
  }

  /**
   * Standard assignment entry point. input: a parsed Stripe-shaped event.
   * Refuses live-mode events until productionApproved; never double-fulfills.
   */
  execute(assignment) {
    return executeWorker({
      worker: WORKER_IDS.FULFILLMENT,
      assignment,
      precheck: (a) => {
        const e = a.input;
        if (!e) return { status: 'rejected', reasons: ['input must be a payment event'] };
        if (e.livemode === true && !this.productionApproved) {
          return { status: 'rejected', reasons: ['live-mode payment refused: production fulfillment not approved'] };
        }
        if (e.status === 'succeeded') {
          const problems = this.validate(e);
          if (problems.length) return { status: 'needs_manual_review', reasons: problems };
        }
        return null;
      },
      fn: async (event) => {
        const result = this.handle(event);
        return { result, manualReview: result.flaggedForManualFollowUp ? ['repeat payment failure'] : [] };
      },
      verify: (r, event) => {
        if (r.status === 'fulfilled') {
          const license = this.crm.getLicense(`${event.customerEmail}:${event.productId}`);
          return [
            { check: 'license exists in CRM and is active', passed: license?.status === 'active' },
            { check: 'access code issued', passed: /^[0-9A-F]{16}$/.test(r.accessCode ?? '') },
            { check: 'exactly one transaction recorded for this payment', passed: this.crm.transactions.filter((t) => t.transactionId === event.transactionId).length === 1 },
          ];
        }
        return [{ check: `non-fulfillment outcome is expected (${r.status})`, passed: ['declined', 'duplicate', 'ignored'].includes(r.status) }];
      },
    });
  }

  /**
   * @param {ReturnType<typeof import('../integrations/stripeWebhook.js').parseStripeEvent>} stripeEvent
   */
  handle(stripeEvent) {
    if (stripeEvent.status === 'failed') {
      return this.handleFailure(stripeEvent);
    }
    if (stripeEvent.status === 'succeeded') {
      if (stripeEvent.transactionId && this.crm.hasTransaction?.(stripeEvent.transactionId)) {
        return { status: 'duplicate', reason: 'payment already fulfilled', transactionId: stripeEvent.transactionId };
      }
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
