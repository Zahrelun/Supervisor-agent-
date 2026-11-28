import { Supervisor } from '../supervisor/supervisor.js';
import { LeadClassifier } from '../workers/leadClassifier.js';
import { EmailWriter } from '../workers/emailWriter.js';
import { FulfillmentWorker } from '../workers/fulfillmentWorker.js';
import { RenewalWorker } from '../workers/renewalWorker.js';
import { IntelligenceWorker } from '../workers/intelligenceWorker.js';
import { ContentWorker } from '../workers/contentWorker.js';
import { verifyStripeSignature, parseStripeEvent } from '../integrations/stripeWebhook.js';
import { LoggingEmailSender } from '../integrations/emailSender.js';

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
   *   emailSender?: import('../integrations/emailSender.js').LoggingEmailSender,
   *   stripeWebhookSecret?: string,
   * }} deps
   */
  constructor({ crm, notionLogger, redditClient, llmClient, emailSender, stripeWebhookSecret }) {
    this.crm = crm;
    this.notionLogger = notionLogger;
    this.emailSender = emailSender ?? new LoggingEmailSender();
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
    await this.notionLogger.logLead({ rawLead, supervisorClassification });

    if (supervisorClassification.routeTo === 'flag_for_manual_review') {
      return { status: 'flagged_for_manual_review', supervisorClassification };
    }

    const classifierOutput = await this.leadClassifier.classify(supervisorClassification);
    await this.notionLogger.logLead({ rawLead, classifierOutput });

    if (classifierOutput.nextAction !== 'send_email') {
      return { status: classifierOutput.nextAction, classifierOutput };
    }

    const emailDraft = this.emailWriter.draft(classifierOutput);
    await this.notionLogger.logEmail(emailDraft);

    if (emailDraft.mode !== 'auto_send') {
      return { status: 'email_' + emailDraft.mode, classifierOutput, emailDraft };
    }

    const sendResult = await this.emailSender.send(emailDraft);
    return { status: 'email_' + emailDraft.mode, classifierOutput, emailDraft, sendResult };
  }

  /**
   * Handles a raw Stripe webhook request. Verifies the signature, parses
   * the event, and — bypassing the supervisor entirely, per the ops doc —
   * routes straight to the fulfillment worker.
   */
  async handleStripeWebhook({ rawBody, signatureHeader }) {
    if (this.stripeWebhookSecret) {
      const valid = verifyStripeSignature(rawBody, signatureHeader, this.stripeWebhookSecret);
      if (!valid) {
        return { status: 'invalid_signature' };
      }
    }

    const event = parseStripeEvent(rawBody);
    const result = this.fulfillmentWorker.handle(event);
    await this.notionLogger.logFulfillment({ event, result });
    return { status: result.status, result };
  }

  /** Scheduled trigger — monthly renewal sweep. */
  async runRenewalSweep(now = new Date()) {
    const result = this.renewalWorker.run(now);
    await this.notionLogger.logRenewal(result);
    return result;
  }

  /** Scheduled trigger — weekly intelligence scan. */
  async runIntelligenceScan(options) {
    if (!this.intelligenceWorker) {
      throw new Error('Orchestrator was constructed without a redditClient; intelligence worker unavailable.');
    }
    const findings = await this.intelligenceWorker.run(options);
    await this.notionLogger.logIntelligence(findings);
    return findings;
  }

  /** Manual/optional trigger — repurpose a finding or classifier summary into content. */
  async runContentGeneration(source, format) {
    const piece = format ? this.contentWorker.generate(source, format) : this.contentWorker.generateAll(source);
    await this.notionLogger.logContent(piece);
    return piece;
  }
}
