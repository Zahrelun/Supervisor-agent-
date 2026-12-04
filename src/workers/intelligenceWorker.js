import { PILLARS, PILLAR_SUBREDDITS, detectPillar } from '../config/pillars.js';
import { findProductByKeywords } from '../config/products.js';

const ANGER_SIGNALS = ['furious', 'angry', 'unacceptable', 'scam', 'ridiculous', 'fed up'];
const FEAR_SIGNALS = ['scared', 'terrified', 'losing my', 'about to be evicted', 'panic'];
const CONFUSION_SIGNALS = ["don't understand", 'confused', 'no idea', 'what do i do', 'unclear'];
const HOPELESS_SIGNALS = ['giving up', 'no point', 'nothing works', 'hopeless'];

// Known problem clusters the worker watches for. In production, clustering
// would be LLM-assisted; this keyword-based version keeps the worker
// deterministic and testable without a network call.
const PROBLEM_SIGNATURES = [
  {
    id: 'bank-payment-reversal',
    pillar: PILLARS.LEGAL,
    description: 'Banks reversing payments without notice, claiming fraud detection',
    keywords: ['reversed', 'chargeback', 'fraud detection', 'flagged my payment'],
  },
  {
    id: 'liheap-doc-denial',
    pillar: PILLARS.BENEFITS,
    description: 'LIHEAP applicants denied over documentation, mistaking it for an eligibility denial',
    keywords: ['liheap', 'denied', 'documentation'],
  },
  {
    id: 'eviction-record-screening',
    pillar: PILLARS.HOUSING,
    description: 'Old or dismissed eviction filings still showing up on tenant screening reports',
    keywords: ['eviction record', 'tenant screening', 'background check'],
  },
  {
    id: 'cps-paperwork-confusion',
    pillar: PILLARS.FAMILY,
    description: 'Parents unsure what CPS paperwork is actually required versus optional',
    keywords: ['cps', 'paperwork', 'case worker'],
  },
];

function classifySentiment(text) {
  const lower = text.toLowerCase();
  const scores = {
    angry: ANGER_SIGNALS.filter((s) => lower.includes(s)).length,
    scared: FEAR_SIGNALS.filter((s) => lower.includes(s)).length,
    confused: CONFUSION_SIGNALS.filter((s) => lower.includes(s)).length,
    hopeless: HOPELESS_SIGNALS.filter((s) => lower.includes(s)).length,
  };
  const [dominant, score] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return score > 0 ? dominant : 'neutral';
}

function recommendAction(frequency, productGap) {
  if (productGap === 'no' && frequency >= 10) return 'build_new_tool';
  if (productGap === 'partial' && frequency >= 5) return 'improve_existing';
  if (frequency >= 5) return 'monitor';
  return productGap === 'yes' ? 'ignore' : 'monitor';
}

/**
 * Worker 5: the research arm. Runs weekly, scans public forums, classifies
 * what it finds, and surfaces product gaps. It never decides what to
 * build — only what's happening and what's missing.
 */
export class IntelligenceWorker {
  /**
   * @param {{ redditClient: import('../integrations/redditClient.js').InMemoryRedditClient }} deps
   */
  constructor({ redditClient }) {
    this.redditClient = redditClient;
  }

  /**
   * @param {{ previousFrequencies?: Record<string, number> }} [options]
   */
  async run({ previousFrequencies = {} } = {}) {
    const subreddits = Object.values(PILLAR_SUBREDDITS).flat();
    const threads = await this.redditClient.scan(subreddits);

    const buckets = new Map(PROBLEM_SIGNATURES.map((sig) => [sig.id, []]));
    for (const thread of threads) {
      if (typeof thread?.title !== 'string' ||
          (thread.body != null && typeof thread.body !== 'string')) continue;
      const text = `${thread.title} ${thread.body ?? ''}`.toLowerCase();
      for (const signature of PROBLEM_SIGNATURES) {
        if (signature.keywords.some((k) => text.includes(k))) {
          buckets.get(signature.id).push(thread);
        }
      }
    }

    const findings = [];
    for (const signature of PROBLEM_SIGNATURES) {
      const matched = buckets.get(signature.id);
      if (matched.length === 0) continue;

      const combinedText = matched.map((t) => `${t.title} ${t.body ?? ''}`).join(' ');
      const sentiment = classifySentiment(combinedText);
      const product = findProductByKeywords(combinedText, signature.pillar);
      const productGap = product ? 'yes' : 'no';
      const frequency = matched.length;
      const previous = previousFrequencies[signature.id];

      findings.push({
        problem: signature.description,
        pillar: signature.pillar,
        frequency,
        previousFrequency: previous ?? null,
        trend: previous == null ? null : frequency > previous ? 'up' : frequency < previous ? 'down' : 'flat',
        sentiment,
        productGap,
        matchedProduct: product ? { id: product.id, name: product.name } : null,
        recommendedAction: recommendAction(frequency, productGap),
        sampleThreadUrls: matched.slice(0, 3).map((t) => t.url).filter(isRedditThreadUrl),
      });
    }

    return findings.sort((a, b) => b.frequency - a.frequency);
  }
}

export { PROBLEM_SIGNATURES };

function isRedditThreadUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  return /^https:\/\/(?:www\.)?reddit\.com\/r\/[a-z0-9_]+\/comments\/[a-z0-9]+(?:\/[a-z0-9_%-]+)*\/?$/i.test(value);
}
