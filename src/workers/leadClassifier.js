import { detectPillar } from '../config/pillars.js';
import { findProductByKeywords, findProductById } from '../config/products.js';
import { extractLeadText } from '../types.js';

const PROBLEM_TEMPLATES = {
  'liheap-doc-explainer':
    "confused about LIHEAP documentation requirements — they think they were denied but the issue is missing paperwork, not eligibility",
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
 * tone, and decides what happens next. Never writes to the customer —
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
    const nextAction = this.decideNextAction({ rawLead, pillar, product });

    return {
      pillar,
      pillarOverridden,
      problem,
      product: product ? { id: product.id, name: product.name } : null,
      tone: supervisorClassification.tone,
      nextAction,
      rawLead,
      classifiedAt: new Date().toISOString(),
    };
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

  decideNextAction({ rawLead, pillar, product }) {
    if (rawLead?.fields?.requestAccessCode === true) return 'send_access_code';
    if (rawLead?.fields?.forIntelligenceQueue === true) return 'add_to_intelligence_queue';
    if (pillar === 'unclear' || !product) return 'flag_for_manual_review';
    return 'send_email';
  }
}
