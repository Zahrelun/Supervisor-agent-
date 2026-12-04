import { PILLARS, PILLAR_SUBREDDITS, detectPillar } from '../config/pillars.js';
import { findProductByKeywords } from '../config/products.js';
import { createHash } from 'node:crypto';
import { isSafeResearchUrl } from '../security/researchUrl.js';
import { executeWorker, WORKER_IDS } from './contract.js';
import { RESEARCH_QUERIES } from '../config/researchQueries.js';
import { CATEGORIES, aggregateComplaints, buildOwnerReview } from './researchFindings.js';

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

// Buy/seek-help intent phrases used by the Opportunity Hunter.
const INTENT_SIGNALS = ['how do i', 'how can i', 'need help', 'anyone know', 'where can i', 'what do i do', 'is there a template', 'looking for', 'help me', 'can someone explain', 'is there a way to', 'feature request', 'wish there was', 'would pay for'];
const KNOWN_SUBREDDITS = new Set(Object.values(PILLAR_SUBREDDITS).flat().map((s) => s.toLowerCase()));

/** Stable key for a thread so the same source is never reported twice. */
export function findingKey(thread) {
  const basis = thread.url ?? (thread.subreddit ? `${thread.subreddit}:${thread.id}` : `${thread.source}:${thread.id}`);
  return createHash('sha256').update(String(basis).toLowerCase()).digest('hex').slice(0, 24);
}

/**
 * Source credibility. Documented heuristic, not a truth oracle: a thread from
 * a watched community with real engagement, a resolvable link and a timestamp
 * is 'medium'; weaker evidence is 'low'. Nothing is 'high' without a human.
 */
function assessAdapterSource(thread) {
  const reasons = [];
  let points = 0;
  if (OFFICIAL_SOURCES.has(thread.source)) { points += 2; reasons.push('official government source'); }
  else if (PUBLIC_PLATFORMS.has(thread.source)) { points += 1; reasons.push('established public platform'); }
  if (/^https:\/\//.test(thread.url ?? '')) { points += 1; reasons.push('https link to the source item'); }
  if ((thread.numComments ?? 0) >= 3 || (thread.score ?? 0) >= 10) { points += 1; reasons.push('engagement from other users'); }
  if (thread.createdAt) { points += 1; reasons.push('has source timestamp'); }
  return { level: points >= 3 ? 'medium' : 'low', points, reasons };
}

const OFFICIAL_SOURCES = new Set(['cfpb', 'federal_register', 'gov_rss']);
const PUBLIC_PLATFORMS = new Set(['hackernews', 'hackernews_algolia', 'stackexchange', 'github']);

export function assessSource(thread) {
  if (thread.source) return assessAdapterSource(thread);
  const reasons = [];
  let points = 0;
  if (KNOWN_SUBREDDITS.has(String(thread.subreddit).toLowerCase())) { points += 1; reasons.push('watched community'); }
  if (/^https:\/\/(www\.)?reddit\.com\//.test(thread.url ?? '')) { points += 1; reasons.push('resolvable permalink'); }
  if ((thread.numComments ?? 0) >= 3 || (thread.score ?? 0) >= 10) { points += 1; reasons.push('engagement from other users'); }
  if (thread.createdAt) { points += 1; reasons.push('has source timestamp'); }
  return { level: points >= 3 ? 'medium' : 'low', points, reasons };
}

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
 * Five finding classes. Nothing is discarded for failing to match an existing
 * product: an unmatched opportunity becomes a new-business or financial
 * review item, a regulatory/news item an emerging problem, and the rest are
 * kept as informational. Legacy Reddit threads (no `source`) keep the old
 * rule of needing intent plus a product match, and are counted if unmatched.
 */
function classifyCategory({ thread, intentHits, product }) {
  if (!thread.source) return intentHits.length && product ? CATEGORIES.EXISTING : null;
  if (product && intentHits.length) return CATEGORIES.EXISTING;
  if (thread.kind === 'regulatory' || thread.kind === 'news') return CATEGORIES.EMERGING;
  if (intentHits.length && thread.theme === 'financial_opportunities') return CATEGORIES.FINANCIAL;
  if (intentHits.length && (thread.theme === 'business_automation' || thread.theme === 'unmet_needs')) return CATEGORIES.NEW_BUSINESS;
  if (intentHits.length) return CATEGORIES.NEW_BUSINESS;
  return CATEGORIES.INFO;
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
  constructor({ redditClient = null, researchClient = null } = {}) {
    // Reddit is optional. `researchClient` (src/integrations/research) is the
    // preferred source: public APIs, RSS and official datasets, with fallback.
    if (!redditClient && !researchClient) throw new Error('IntelligenceWorker needs a researchClient or redditClient');
    this.redditClient = redditClient;
    this.researchClient = researchClient;
  }

  /** Returns { threads, sourceReport }. Throws if every source fails. */
  async fetchThreads({ queries, subreddits, limit } = {}) {
    if (this.researchClient) {
      const { items, report, queryTotals } = await this.researchClient.search({ queries: queries ?? RESEARCH_QUERIES, limit });
      return { threads: items, sourceReport: report, queryTotals: queryTotals ?? [] };
    }
    const threads = await this.redditClient.scan(subreddits ?? Object.values(PILLAR_SUBREDDITS).flat());
    return { threads, sourceReport: [{ adapter: 'reddit', status: 'ok', items: threads.length }] };
  }

  /**
   * Opportunity Hunter: finds threads where someone is actively seeking help
   * that one of our products addresses. Dedupes within the batch and against
   * `knownFindingKeys` (persisted by the execution layer, not here).
   * Scraped text is treated strictly as data: it is matched, never executed
   * or interpolated into instructions.
   */
  hunt(threads, { knownFindingKeys = [], now = new Date() } = {}) {
    const known = new Set(knownFindingKeys);
    const seen = new Set();
    const opportunities = [];
    const informational = [];
    let duplicates = 0;
    let complaintsExcluded = 0;
    let unmatchedLegacy = 0;
    let unsafeSkipped = 0;
    for (const thread of threads) {
      // Consumer complaints are aggregate market intelligence only. They are
      // never findings, leads, or persisted keys; see aggregateComplaints().
      if (thread?.kind === 'complaint') { complaintsExcluded += 1; continue; }
      if (!isResearchThread(thread) || !isSafeResearchUrl(thread.url)) { unsafeSkipped += 1; continue; }
      const key = findingKey(thread);
      if (known.has(key) || seen.has(key)) { duplicates += 1; continue; }
      seen.add(key);
      const text = `${thread.title} ${thread.body ?? ''}`.toLowerCase();
      const intentHits = INTENT_SIGNALS.filter((s) => text.includes(s));
      const product = intentHits.length ? findProductByKeywords(text) : null;
      const credibility = assessSource(thread);
      const confidence = Number(Math.min(1, 0.3 + 0.15 * intentHits.length + 0.1 * credibility.points).toFixed(2));
      const category = classifyCategory({ thread, intentHits, product });
      if (!category) { unmatchedLegacy += 1; continue; }
      const finding = {
        findingKey: key,
        kind: category === CATEGORIES.INFO ? 'informational' : 'opportunity',
        category,
        theme: thread.theme ?? null,
        query: thread.query ?? null,
        title: String(thread.title).slice(0, 200),
        sourceUrl: thread.url,
        sourcePostedAt: thread.createdAt ?? null,
        retrievedAt: now.toISOString(),
        matchedProduct: product ? { id: product.id, name: product.name } : null,
        source: thread.source ?? 'reddit',
        sourceKind: thread.kind ?? null,
        attribution: thread.attribution ?? null,
        score: thread.score ?? 0,
        numComments: thread.numComments ?? 0,
        intentSignals: intentHits,
        sourceCredibility: credibility,
        confidence,
        // Only a matched existing product can be actionable. Everything else
        // goes to the owner as a review item and is never auto-actionable.
        actionable: category === CATEGORIES.EXISTING && confidence >= 0.6 && credibility.level !== 'low',
      };
      (category === CATEGORIES.INFO ? informational : opportunities).push(finding);
    }
    opportunities.sort((a, b) => b.confidence - a.confidence);
    const ownerReview = [
      ...buildOwnerReview(opportunities, CATEGORIES.NEW_BUSINESS),
      ...buildOwnerReview(opportunities, CATEGORIES.FINANCIAL),
    ];
    const countBy = (c) => opportunities.filter((o) => o.category === c).length;
    return {
      opportunities,
      informational,
      ownerReview,
      categoryCounts: {
        [CATEGORIES.EXISTING]: countBy(CATEGORIES.EXISTING),
        [CATEGORIES.NEW_BUSINESS]: countBy(CATEGORIES.NEW_BUSINESS),
        [CATEGORIES.FINANCIAL]: countBy(CATEGORIES.FINANCIAL),
        [CATEGORIES.EMERGING]: countBy(CATEGORIES.EMERGING),
        [CATEGORIES.INFO]: informational.length,
      },
      duplicatesSkipped: duplicates,
      complaintsAggregatedOnly: complaintsExcluded,
      unmatchedLegacyThreads: unmatchedLegacy,
      unsafeOrMalformedSkipped: unsafeSkipped,
      // Keys of reported findings only (Codex security change): skipped, unsafe and complaint items are never persisted.
      newFindingKeys: [...opportunities, ...informational].map(({ findingKey }) => findingKey),
    };
  }

  /**
   * Standard assignment entry point.
   * input: { mode?: 'opportunity'|'problem'|'both', threads?: Thread[] (fixtures), knownFindingKeys?, previousFrequencies? }
   * Without `threads`, performs a read-only scan through the configured redditClient.
   */
  async execute(assignment) {
    let sourceFailure;
    const envelope = await executeWorker({
      worker: WORKER_IDS.INTELLIGENCE,
      assignment,
      fn: async (input) => {
        const now = new Date();
        let fetched;
        try {
          fetched = input.threads
            ? { threads: input.threads, sourceReport: [{ adapter: 'fixture', status: 'ok', items: input.threads.length }], queryTotals: input.queryTotals ?? [] }
            : await this.fetchThreads(input);
        } catch (error) {
          if (error?.code === 'all_sources_failed') sourceFailure = error.report;
          throw error;
        }
        const threads = fetched.threads;
        const mode = input.mode ?? 'both';
        const result = { scannedThreads: threads.length, retrievedAt: now.toISOString(), sourceReport: fetched.sourceReport };
        if (mode !== 'problem') Object.assign(result, this.hunt(threads, { knownFindingKeys: input.knownFindingKeys, now }));
        if (mode !== 'opportunity') {
          result.problems = await this.run({ previousFrequencies: input.previousFrequencies, threads });
        }
        // Complaint aggregates and regulatory/news items form one emerging-problems list.
        const aggregate = aggregateComplaints(threads.filter((t) => t?.kind === 'complaint'), { queryTotals: fetched.queryTotals });
        result.emergingProblems = [
          ...aggregate.emergingProblems,
          ...(result.opportunities ?? []).filter((o) => o.category === CATEGORIES.EMERGING),
        ];
        result.complaintPrivacy = { aggregatedOnly: true, suppressedGroups: aggregate.suppressedGroups, suppressedComplaints: aggregate.suppressedComplaints, minGroupSize: 3 };
        const sources = [...(result.opportunities ?? []).map((o) => ({ url: o.sourceUrl, title: o.title, retrievedAt: o.retrievedAt })),
          ...(result.problems ?? []).flatMap((p) => p.sampleThreadUrls.map((url) => ({ url, retrievedAt: now.toISOString() })))];
        return { result, sources, manualReview: threads.length === 0 ? ['scan returned no threads'] : [] };
      },
      verify: (r) => [
        { check: 'every owner-review item has cost, barriers, demand, evidence and confidence', passed: (r.ownerReview ?? []).every((o) => o.estimatedStartupCost && o.barriersToEntry?.length && o.potentialDemand && o.supportingEvidence?.length && Number.isFinite(o.confidence)) },
        { check: 'no individual complaint ids, narratives or links in output', passed: !/"complaint_id"|"narrative"|consumerfinance\.gov\/data-research\/consumer-complaints\/search/i.test(JSON.stringify(r)) && (r.emergingProblems ?? []).filter((e) => e.type === 'complaint_aggregate').every((e) => e.complaintsInSample >= r.complaintPrivacy.minGroupSize) },
        { check: 'every scanned item is accounted for in a category, duplicate, complaint aggregate, unsafe-skipped or legacy-unmatched count', passed: !r.categoryCounts || Object.values(r.categoryCounts).reduce((a, b) => a + b, 0) + r.duplicatesSkipped + r.complaintsAggregatedOnly + r.unmatchedLegacyThreads + (r.unsafeOrMalformedSkipped ?? 0) === r.scannedThreads },
        { check: 'every opportunity has a source link and timestamps', passed: (r.opportunities ?? []).every((o) => o.sourceUrl && o.retrievedAt) },
        { check: 'every opportunity has a confidence in 0..1', passed: (r.opportunities ?? []).every((o) => o.confidence >= 0 && o.confidence <= 1) },
        { check: 'at least one research source answered', passed: (r.sourceReport ?? []).some((s) => s.status === 'ok') },
        { check: 'no duplicate finding keys', passed: new Set((r.opportunities ?? []).map((o) => o.findingKey)).size === (r.opportunities ?? []).length },
      ],
    });
    if (sourceFailure) envelope.result = { scannedThreads: 0, sourceReport: sourceFailure };
    return envelope;
  }

  /**
   * @param {{ previousFrequencies?: Record<string, number>, threads?: object[] }} [options]
   */
  async run({ previousFrequencies = {}, threads: provided } = {}) {
    const threads = (provided ?? (await this.fetchThreads()).threads).filter((t) => t?.kind !== 'complaint');

    const buckets = new Map(PROBLEM_SIGNATURES.map((sig) => [sig.id, []]));
    for (const thread of threads) {
      if (!isResearchThread(thread)) continue;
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
        sampleThreadUrls: matched.slice(0, 3).map((t) => t.url).filter(this.researchClient ? isSafeResearchUrl : isRedditThreadUrl),
      });
    }

    return findings.sort((a, b) => b.frequency - a.frequency);
  }
}

export { PROBLEM_SIGNATURES, CATEGORIES };

function isRedditThreadUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  return /^https:\/\/(?:www\.)?reddit\.com\/r\/[a-z0-9_]+\/comments\/[a-z0-9]+(?:\/[a-z0-9_%-]+)*\/?$/i.test(value);
}

function isResearchThread(thread) {
  return typeof thread?.title === 'string' &&
    (thread.body == null || typeof thread.body === 'string');
}
