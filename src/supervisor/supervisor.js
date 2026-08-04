import { detectPillar } from '../config/pillars.js';
import { findProductByKeywords } from '../config/products.js';
import { extractLeadText, detectTone } from '../types.js';

/**
 * The supervisor is not a worker: it never produces customer-facing text.
 * Given a raw lead, it makes the four routing decisions described in the
 * operations doc (pillar, product hint, tone, next worker) and hands the
 * result to the first worker in the chain.
 */
export class Supervisor {
  /**
   * @param {import('../types.js').RawLead} rawLead
   * @returns {import('../types.js').SupervisorClassification}
   */
  classify(rawLead) {
    if (!rawLead || (!rawLead.email && !rawLead.fields)) {
      return {
        pillar: 'unclear',
        productHint: null,
        tone: 'direct',
        routeTo: 'flag_for_manual_review',
        rawLead,
        classifiedAt: new Date().toISOString(),
      };
    }

    const text = extractLeadText(rawLead);
    const pillar = detectPillar(text) ?? 'unclear';
    const productHint = pillar !== 'unclear' ? findProductByKeywords(text, pillar)?.id ?? null : null;
    const tone = detectTone(text);

    // Every lead-shaped trigger (form submit, tool completion) is handed to
    // the classifier first, which adds depth before anything customer-facing
    // is written. Fulfillment (Stripe) and scheduled workers never come
    // through here.
    const routeTo = 'lead_classifier';

    return {
      pillar,
      productHint,
      tone,
      routeTo,
      rawLead,
      classifiedAt: new Date().toISOString(),
    };
  }
}
