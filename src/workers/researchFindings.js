import { createHash } from 'node:crypto';
import { findProductByKeywords } from '../config/products.js';

/**
 * Pure helpers that turn research items into the five finding classes and
 * the owner-review records. Everything numeric here is a transparent
 * heuristic, labelled as an estimate in the output. None of it is market
 * research and none of it replaces the owner's judgment.
 */
export const CATEGORIES = Object.freeze({
  EXISTING: 'existing_product_opportunity',
  NEW_BUSINESS: 'new_business_opportunity',
  FINANCIAL: 'financial_opportunity',
  EMERGING: 'emerging_problem',
  INFO: 'informational',
});

export const CFPB_LANDING_URL = 'https://www.consumerfinance.gov/data-research/consumer-complaints/';
export const MIN_COMPLAINT_GROUP = 3;
const MAX_OWNER_CONFIDENCE = 0.7;

const hash = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 12);

// ---------- business-model inference and estimates (heuristic) ----------
const MODELS = [
  { id: 'regulated_financial', re: /surplus|overage|lending|loan|credit repair|debt settlement|collection|insurance|tax prep|escrow|payment process|unclaimed|recovery/i,
    cost: [3000, 25000], basis: 'State licensing or registration, bonding, and legal review typically dominate cost.',
    barriers: ['Licensing or registration rules that vary by state', 'Legal review of contracts and fee limits', 'Liability and consumer-protection compliance'] },
  { id: 'software_automation', re: /automat|workflow|integrat|\bapi\b|saas|no-code|plugin|invoice|\bbot\b|\bapp\b|\btool\b|dashboard|reminder|onboarding/i,
    cost: [200, 5000], basis: 'MVP on no-code and free tiers plus existing Make/Notion stack; a custom build would run $10,000 to $50,000.',
    barriers: ['Many incumbent tools to compete with (not researched)', 'Customer acquisition cost', 'Ongoing support and maintenance'] },
  { id: 'digital_product', re: /template|guide|planner|course|ebook|\bkit\b|checklist|worksheet|playbook/i,
    cost: [0, 500], basis: 'Mostly the owner\'s time; listing fees and basic design tools.',
    barriers: ['Low barriers mean easy copying', 'Audience trust and discovery', 'Accuracy of consumer-rights content'] },
  { id: 'service', re: /./, cost: [0, 2000], basis: 'Time-based service; tools and insurance only.',
    barriers: ['Owner time does not scale', 'Trust and credentials in the niche', 'Possible unauthorized-practice-of-law limits for legal-adjacent help'] },
];

export function inferModel(text) {
  return MODELS.find((m) => m.re.test(text)) ?? MODELS.at(-1);
}

const day = (iso) => (iso ? String(iso).slice(0, 10) : null);

function demandFrom(items) {
  const sources = new Set(items.map((i) => i.source));
  const engagement = items.reduce((n, i) => n + (i.score ?? 0) + (i.numComments ?? 0), 0);
  const dates = items.map((i) => day(i.sourcePostedAt)).filter(Boolean).sort();
  let level = 'low';
  if (items.length >= 5 && sources.size >= 2) level = 'high';
  else if (items.length >= 3 || engagement >= 50) level = 'medium';
  return { level, mentions: items.length, distinctSources: sources.size, engagement, firstSeen: dates[0] ?? null, lastSeen: dates.at(-1) ?? null };
}

/** Groups findings of one category into owner-review records. */
export function buildOwnerReview(findings, category) {
  const groups = new Map();
  for (const f of findings.filter((x) => x.category === category)) {
    const key = `${f.theme ?? 'unknown'}:${f.query ?? f.title.toLowerCase().split(/\W+/).slice(0, 3).join('-')}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  return [...groups.entries()].map(([key, items]) => {
    const text = items.map((i) => `${i.title} ${i.query ?? ''}`).join(' ');
    const model = inferModel(text);
    const demand = demandFrom(items);
    const credMedium = items.filter((i) => i.sourceCredibility?.level === 'medium').length;
    const confidence = Number(Math.min(MAX_OWNER_CONFIDENCE, 0.2 + 0.1 * Math.min(items.length, 5) + (demand.distinctSources > 1 ? 0.1 : 0) + (credMedium ? 0.05 : 0)).toFixed(2));
    const best = [...items].sort((a, b) => b.confidence - a.confidence)[0];
    return {
      reviewId: `rev-${hash(key)}`,
      category,
      title: best.title,
      theme: best.theme ?? null,
      model: model.id,
      estimatedStartupCost: { lowUsd: model.cost[0], highUsd: model.cost[1], basis: model.basis, confidence: 'low', note: 'Heuristic estimate by business model, not researched. Owner must validate.' },
      barriersToEntry: [...model.barriers, 'Existing competitors and pricing were not researched'],
      potentialDemand: demand,
      supportingEvidence: items.slice(0, 8).map((i) => ({ url: i.sourceUrl, title: i.title, source: i.source, postedAt: i.sourcePostedAt, credibility: i.sourceCredibility?.level ?? null })),
      confidence,
      caveats: ['Built from public posts and regulatory notices, not customer interviews.', 'Demand level counts mentions and engagement in this scan only.', 'Confidence is capped at 0.7 because nothing here is market-validated.'],
      disposition: 'owner_review',
      status: 'unreviewed',
    };
  }).sort((a, b) => b.confidence - a.confidence);
}

// ---------- complaints: aggregate only ----------
/**
 * Turns individual CFPB complaint rows into group counts. Individual
 * complaints (ids, narratives, links, companies) never leave this function.
 * Groups smaller than MIN_COMPLAINT_GROUP are suppressed and only counted.
 */
export function aggregateComplaints(complaints, { minGroup = MIN_COMPLAINT_GROUP, queryTotals = [] } = {}) {
  const groups = new Map();
  for (const c of complaints) {
    const key = c.title;
    if (!groups.has(key)) groups.set(key, { title: c.title, query: c.query ?? null, dates: [], count: 0 });
    const g = groups.get(key);
    g.count += 1;
    if (c.createdAt) g.dates.push(day(c.createdAt));
  }
  const shown = [];
  let suppressedGroups = 0;
  let suppressedComplaints = 0;
  for (const g of groups.values()) {
    if (g.count < minGroup) { suppressedGroups += 1; suppressedComplaints += g.count; continue; }
    g.dates.sort();
    const product = findProductByKeywords(`${g.title} ${g.query ?? ''}`);
    const matchTotal = queryTotals.find((t) => t.query === g.query)?.totalMatches ?? null;
    shown.push({
      type: 'complaint_aggregate',
      category: CATEGORIES.EMERGING,
      problem: g.title,
      complaintsInSample: g.count,
      totalMatchesForQuery: matchTotal,
      periodStart: g.dates[0] ?? null,
      periodEnd: g.dates.at(-1) ?? null,
      matchedProduct: product ? { id: product.id, name: product.name } : null,
      productGap: product ? 'covered' : 'possible_gap',
      source: 'cfpb',
      sourceUrl: CFPB_LANDING_URL,
      attribution: 'CFPB Consumer Complaint Database (CC0). Aggregate counts only; no individual complaints are retained or output.',
      disposition: g.count >= 10 ? 'owner_review' : 'monitor',
    });
  }
  return { emergingProblems: shown.sort((a, b) => b.complaintsInSample - a.complaintsInSample), suppressedGroups, suppressedComplaints };
}
