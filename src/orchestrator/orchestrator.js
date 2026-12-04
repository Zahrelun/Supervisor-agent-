import { Supervisor } from '../supervisor/supervisor.js';
import { LeadClassifier } from '../workers/leadClassifier.js';
import { EmailWriter } from '../workers/emailWriter.js';
import { FulfillmentWorker } from '../workers/fulfillmentWorker.js';
import { RenewalWorker } from '../workers/renewalWorker.js';
import { IntelligenceWorker } from '../workers/intelligenceWorker.js';
import { ContentWorker } from '../workers/contentWorker.js';
import { verifyStripeSignature, parseStripeEvent } from '../integrations/stripeWebhook.js';
import { isEmail, isRecord, parseJson } from '../security/httpInput.js';
import { findProductById } from '../config/products.js';

/**
 * Wires every trigger (form submit, Stripe webhook, scheduled job) to the
 * supervisor and the six workers, and logs every step to Notion. This is
 * the "how the workers connect" diagram from the ops doc, expressed as code.
 */
export class Orchestrator {
  /**
   * @param {{
   *   crm: import('../integrations/crm.js').InMemoryCrm,
   *   notionLogger: import('../integrations/notionLogger.js').InMemoryNotionLogger,
   *   redditClient?: import('../integrations/redditClient.js').InMemoryRedditClient,
   *   llmClient?: import('../integrations/llmClient.js').RuleBasedLLMClient,
   *   stripeWebhookSecret?: string,
   * }} deps
   */
  constructor({ crm, notionLogger, redditClient, llmClient, stripeWebhookSecret }) {
    this.crm = crm;
    this.notionLogger = notionLogger;
    this.stripeWebhookSecret = stripeWebhookSecret;

    this.supervisor = new Supervisor();
    this.leadClassifier = new LeadClassifier({ llmClient });
    this.emailWriter = new EmailWriter();
    this.fulfillmentWorker = new FulfillmentWorker({ crm });
    this.renewalWorker = new RenewalWorker({ crm });
    this.intelligenceWorker = redditClient ? new IntelligenceWorker({ redditClient }) : null;
    this.contentWorker = new ContentWorker();
  }

  /**
   * Handles a lead-shaped trigger: form submission or tool completion.
   * Supervisor -> classifier -> (email writer | flag).
   */
  async handleLead(rawLead) {
    const supervisorClassification = this.supervisor.classify(rawLead);
    await this.notionLogger.logLead({ pillar: supervisorClassification.pillar, route: supervisorClassification.routeTo });

    if (supervisorClassification.routeTo === 'flag_for_manual_review') {
      return { status: 'flagged_for_manual_review', supervisorClassification };
    }

    const classifierOutput = await this.leadClassifier.classify(supervisorClassification);
    await this.notionLogger.logLead({ pillar: classifierOutput.pillar, action: classifierOutput.nextAction });

    if (classifierOutput.nextAction !== 'send_email') {
      return { status: classifierOutput.nextAction, classifierOutput };
    }

    const emailDraft = { ...this.emailWriter.draft(classifierOutput), mode: 'draft' };
    await this.notionLogger.logEmail({ mode: emailDraft.mode });
    return { status: 'email_draft', classifierOutput, emailDraft };
  }

  /**
   * Handles a raw Stripe webhook request. Verifies the signature, parses
   * the event, and — bypassing the supervisor entirely, per the ops doc —
   * routes straight to the fulfillment worker.
   */
  async handleStripeWebhook({ rawBody, signatureHeader }) {
    if (!this.stripeWebhookSecret?.trim()) return { status: 'stripe_unavailable' };
    if (!verifyStripeSignature(rawBody, signatureHeader, this.stripeWebhookSecret)) {
      return { status: 'invalid_signature' };
    }

    let payload;
    try {
      payload = parseJson(typeof rawBody === 'string' ? Buffer.from(rawBody) : rawBody);
    } catch {
      return { status: 'invalid_payload' };
    }
    if (!isRecord(payload) || !isStripeId(payload.id, 'evt') ||
        typeof payload.type !== 'string' || !/^[a-z_.]{1,100}$/.test(payload.type) ||
        !isRecord(payload.data?.object)) {
      return { status: 'invalid_payload' };
    }
    if (payload.livemode !== false || payload.data.object.livemode === true) {
      return { status: 'live_event_blocked' };
    }

    const event = parseStripeEvent(payload);
    if (event.status === 'unknown') return { status: 'ignored' };
    if (payload.type === 'checkout.session.completed' &&
        payload.data.object.payment_status !== 'paid') {
      return { status: 'ignored' };
    }

    if (!isEmail(event.customerEmail) || typeof event.productId !== 'string' ||
        !findProductById(event.productId) || !isStripeId(payload.data.object.id) ||
        (event.status === 'succeeded' &&
          (!Number.isSafeInteger(event.amountCents) || event.amountCents < 0))) {
      return { status: 'invalid_payload' };
    }
    const envelope = await this.fulfillmentWorker.execute({
      taskId: event.eventId, type: 'payment', input: event,
    });
    const result = envelope.result ?? { status: envelope.status };
    await this.notionLogger.logFulfillment({ type: event.type, status: result.status });
    return { status: result.status, result };
  }

  /** Scheduled trigger — monthly renewal sweep. */
  async runRenewalSweep(now = new Date()) {
    const result = this.renewalWorker.run(now);
    await this.notionLogger.logRenewal({
      thirtyDayNotices: result.thirtyDayNotices.length,
      finalNotices: result.finalNotices.length,
      archived: result.archived.length,
    });
    return result;
  }

  /** Scheduled trigger — weekly intelligence scan. */
  async runIntelligenceScan(options) {
    if (!this.intelligenceWorker) {
      throw new Error('Orchestrator was constructed without a redditClient; intelligence worker unavailable.');
    }
    const findings = await this.intelligenceWorker.run(options);
    await this.notionLogger.logIntelligence({ count: findings.length });
    return findings;
  }

  /** Manual/optional trigger — repurpose a finding or classifier summary into content. */
  async runContentGeneration(source, format) {
    const piece = format ? this.contentWorker.generate(source, format) : this.contentWorker.generateAll(source);
    await this.notionLogger.logContent({ count: Array.isArray(piece) ? piece.length : 1 });
    return piece;
  }
}

function isStripeId(value, prefix) {
  return typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{1,254}$/.test(value) &&
    (!prefix || value.startsWith(prefix + '_'));
}
