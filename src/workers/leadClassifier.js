import { detectPillar } from '../config/pillars.js';
import { findProductByKeywords, findProductById, PRODUCTS } from '../config/products.js';
import { executeWorker, WORKER_IDS } from './contract.js';
import { Supervisor } from '../supervisor/supervisor.js';
import { extractLeadText } from '../types.js';

const PROBLEM_TEMPLATES = {
  'liheap-doc-explainer':
    "confused about LIHEAP documentation requirements â€” they think they were denied but the issue is missing paperwork, not eligibility",
  'snap-denial-appeal-kit':
    'trying to appeal a SNAP denial and unsure what evidence or timeline the appeal actually requires',
  'eviction-data-suppression-kit':
    'worried an old eviction record is showing up on tenant screening reports and blocking new housing applications',
  'lease-defense-guide':
    "dealing with a landlord dispute and doesn't know what their lease actually obligates either side to do",
  'debt-collector-response-kit':
    'being contacted by a debt collector and unsure which responses are required versus optional',
  'custody-paperwork-navigator':
    'lost in family court paperwork and unsure what filing is actually due next',
};

/**
 * Worker 1: the first worker the supervisor hands off to. Confirms the
 * pillar, names the problem in plain language, matches a product, sets
 * tone, and decides what happens next. Never writes to the customer â€”
 * only to the next worker.
 */
export class LeadClassifier {
  /**
   * @param {{ llmClient?: import('../integrations/llmClient.js').RuleBasedLLMClient }} [deps]
   */
  constructor({ llmClient } = {}) {
    this.llmClient = llmClient ?? null;
  }

  /**
   * @param {import('../types.js').SupervisorClassification} supervisorClassification
   */
  async classify(supervisorClassification) {
    const { rawLead } = supervisorClassification;
    const text = extractLeadText(rawLead);

    let pillar = supervisorClassification.pillar;
    let pillarOverridden = false;
    if (pillar === 'unclear') {
      const detected = detectPillar(text);
      if (detected) {
        pillar = detected;
        pillarOverridden = true;
      }
    }

    const product = pillar !== 'unclear'
      ? (supervisorClassification.productHint && findProductById(supervisorClassification.productHint))
        ?? findProductByKeywords(text, pillar)
      : null;

    const problem = await this.describeProblem(product, pillar, text);

    const { confidence, reviewReasons } = this.assessConfidence({ pillar, pillarOverridden, product, text });
    const nextAction = this.decideNextAction({ rawLead, pillar, product, uncertain: reviewReasons.length > 0 });
    const related = product
      ? PRODUCTS.filter((p) => p.pillar === product.pillar && p.id !== product.id).map((p) => ({ id: p.id, name: p.name }))
      : [];

    return {
      pillar,
      pillarOverridden,
      problem,
      product: product ? { id: product.id, name: product.name } : null,
      recommendations: {
        primaryProduct: product ? { id: product.id, name: product.name, priceCents: product.priceCents } : null,
        relatedProducts: related,
      },
      confidence,
      uncertain: reviewReasons.length > 0,
      reviewReasons,
      tone: supervisorClassification.tone,
      nextAction,
      rawLead,
      classifiedAt: new Date().toISOString(),
    };
  }

  /** Deterministic confidence: uncertain classifications are flagged, never silently routed. */
  assessConfidence({ pillar, pillarOverridden, product, text }) {
    const reviewReasons = [];
    let confidence = 0.4;
    if (pillar !== 'unclear') confidence += 0.2; else reviewReasons.push('pillar could not be determined');
    if (product) confidence += 0.3; else reviewReasons.push('no product matched');
    if (!pillarOverridden) confidence += 0.1; else reviewReasons.push('pillar inferred by classifier, not supervisor');
    if (!text || text.trim().length < 15) { confidence -= 0.2; reviewReasons.push('very little text to classify'); }
    return { confidence: Math.max(0, Math.min(1, Number(confidence.toFixed(2)))), reviewReasons };
  }

  /**
   * Standard assignment entry point. input: a RawLead.
   * Runs the supervisor's routing decision first, then the classifier.
   */
  execute(assignment) {
    return executeWorker({
      worker: WORKER_IDS.LEAD_CLASSIFIER,
      assignment,
      precheck: (a) => (!a.input || (!a.input.email && !a.input.fields))
        ? { status: 'rejected', reasons: ['input must be a lead with email or fields'] }
        : null,
      fn: async (rawLead) => {
        const classification = new Supervisor().classify(rawLead);
        const result = await this.classify(classification);
        return { result, manualReview: result.uncertain ? result.reviewReasons : [] };
      },
      verify: (r) => [
        { check: 'pillar present', passed: typeof r.pillar === 'string' },
        { check: 'nextAction is a known action', passed: ['send_email', 'send_access_code', 'flag_for_manual_review', 'add_to_intelligence_queue'].includes(r.nextAction) },
        { check: 'uncertain classifications never route to send_email', passed: !(r.uncertain && r.nextAction === 'send_email') },
      ],
    });
  }

  async describeProblem(product, pillar, text) {
    if (this.llmClient) {
      const prompt = `In one plain-language sentence (no jargon), describe what this person is struggling with. Lead notes: "${text}"`;
      const llmAnswer = await this.llmClient.complete(prompt);
      if (llmAnswer) return llmAnswer.trim();
    }

    if (product && PROBLEM_TEMPLATES[product.id]) {
      return PROBLEM_TEMPLATES[product.id];
    }
    if (pillar !== 'unclear') {
      return `has a ${pillar.toLowerCase()} problem that hasn't been matched to a specific product yet`;
    }
    return 'reached out but the problem is not yet clear from the submitted information';
  }

  decideNextAction({ rawLead, pillar, product, uncertain }) {
    if (rawLead?.fields?.requestAccessCode === true) return 'send_access_code';
    if (rawLead?.fields?.forIntelligenceQueue === true) return 'add_to_intelligence_queue';
    if (uncertain || pillar === 'unclear' || !product) return 'flag_for_manual_review';
    return 'send_email';
  }
}
