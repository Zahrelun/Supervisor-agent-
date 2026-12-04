import { executeWorker, WORKER_IDS } from './contract.js';

const MAX_WORDS = 150;
export const DRAFT_FROM = 'admin@useeitllc.com';

const EMAIL_TEMPLATES = {
  'liheap-doc-explainer': {
    subject: "Your LIHEAP application isn't dead",
    body: [
      "Here's what's actually happening.",
      '',
      "LIHEAP didn't deny you because you don't qualify. They denied you because you didn't submit the exact document their system expects — in most cases, it's a specific utility bill from the last 30 days with your name and address matching exactly.",
      '',
      'I put together a step-by-step guide that shows you which document to grab and how to resubmit: {link}',
      '',
      'This takes about 10 minutes and you can do it today.',
    ].join('\n'),
  },
  'eviction-data-suppression-kit': {
    subject: 'That eviction record is not automatically permanent',
    body: [
      "Here's what's actually happening.",
      '',
      'Tenant screening companies pull eviction filings even when the case was dismissed, sealed, or never resulted in an actual eviction. The record stays unless someone disputes it directly with the screening company.',
      '',
      'The kit walks you through exactly which dispute letter to send and to which company: {link}',
      '',
      'Most disputes get a response within 30 days.',
    ].join('\n'),
  },
};

const FALLBACK_OPENERS = {
  urgent: "Here's what needs to happen right now.",
  educational: "Here's what's actually going on, in plain terms.",
  reassuring: "This is fixable, and here's how.",
  direct: "Here's what's actually happening.",
};

/**
 * Worker 2: drafts the customer-facing email in the operator's voice.
 * Tone rules are enforced structurally rather than left to prose
 * conventions: no greeting, name the system problem honestly, end with
 * one action, stay under 150 words.
 */
export class EmailWriter {
  /**
   * @param {{ autoSendConfidenceThreshold?: number }} [options]
   */
  constructor({ autoSendConfidenceThreshold = 0.85 } = {}) {
    this.autoSendConfidenceThreshold = autoSendConfidenceThreshold;
  }

  /**
   * @param {import('./leadClassifier.js').LeadClassifier extends never ? never : any} classifierOutput
   */
  draft(classifierOutput) {
    const { rawLead, product, tone, problem, pillarOverridden } = classifierOutput;
    const to = rawLead?.email ?? null;
    const link = product ? `https://unboundstatus.com/products/${product.id}` : 'https://unboundstatus.com';

    const template = product && EMAIL_TEMPLATES[product.id];
    const { subject, body } = template
      ? { subject: template.subject, body: template.body.replaceAll('{link}', link) }
      : this.buildFallback({ tone, problem, product, link });

    const confidence = this.scoreConfidence({ product, pillarOverridden });
    // Draft-only policy (D-005): nothing is ever sent automatically. High
    // confidence is recorded as `wouldAutoSend` for the owner's review
    // only; `mode` is always 'draft'.
    const wouldAutoSend = confidence >= this.autoSendConfidenceThreshold;
    const mode = 'draft';

    return {
      to,
      subject,
      body: enforceWordLimit(body, MAX_WORDS),
      tone,
      mode,
      wouldAutoSend,
      confidence,
      draftedAt: new Date().toISOString(),
    };
  }

  /**
   * Pure builder for a Zoho Mail *draft* (never a send). Matches the Zoho
   * createDraft shape used by the Make scenarios: fromAddress, toAddress,
   * subject, content, mailFormat.
   */
  buildZohoDraft(draft, fromAddress = DRAFT_FROM) {
    return {
      fromAddress,
      toAddress: [draft.to],
      subject: draft.subject,
      content: draft.body,
      mailFormat: 'plaintext',
      action: 'draft',
    };
  }

  /** Standard assignment entry point. Requires approved:true and a classifier output as input. */
  execute(assignment) {
    return executeWorker({
      worker: WORKER_IDS.EMAIL_WRITER,
      assignment,
      precheck: (a) => {
        if (a.approved !== true) return { status: 'needs_manual_review', reasons: ['assignment is not approved'] };
        if (!a.input?.rawLead) return { status: 'rejected', reasons: ['input must be classifier output'] };
        if (a.input.nextAction && a.input.nextAction !== 'send_email') {
          return { status: 'rejected', reasons: [`classifier next action is ${a.input.nextAction}, not send_email`] };
        }
        return null;
      },
      fn: async (classifierOutput) => {
        const draft = this.draft(classifierOutput);
        const zohoDraft = draft.to ? this.buildZohoDraft(draft) : null;
        return {
          result: { draft, zohoDraft, sent: false },
          manualReview: draft.to ? [] : ['no recipient address on the lead'],
        };
      },
      verify: (r) => [
        { check: 'mode is draft', passed: r.draft.mode === 'draft' },
        { check: 'nothing was sent', passed: r.sent === false },
        { check: 'body within word limit', passed: r.draft.body.split(/\s+/).filter(Boolean).length <= MAX_WORDS + 1 },
        { check: 'zoho payload is a draft from admin address', passed: !r.zohoDraft || (r.zohoDraft.action === 'draft' && r.zohoDraft.fromAddress === DRAFT_FROM) },
      ],
    });
  }

  buildFallback({ tone, problem, product, link }) {
    const opener = FALLBACK_OPENERS[tone] ?? FALLBACK_OPENERS.direct;
    const productLine = product
      ? `${product.name} walks you through it step by step: ${link}`
      : `Take a look at what's available here: ${link}`;

    return {
      subject: product ? `About ${product.name}` : "Here's what's going on",
      body: [
        opener,
        '',
        `You ${problem}.`,
        '',
        productLine,
      ].join('\n'),
    };
  }

  scoreConfidence({ product, pillarOverridden }) {
    let score = 0.6;
    if (product) score += 0.25;
    if (!pillarOverridden) score += 0.1;
    return Math.min(1, score);
  }
}

function enforceWordLimit(body, maxWords) {
  const words = body.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return body;
  return words.slice(0, maxWords).join(' ') + '…';
}
