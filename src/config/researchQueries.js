/**
 * Default research queries by theme. Themes decide which adapters answer
 * (each adapter declares the themes it supports). Edit here, not in adapters.
 * Queries are short, specific noun phrases: the relevance filter requires at
 * least half of a query's terms to appear in a result, so vague queries
 * return nothing rather than noise.
 */
export const RESEARCH_QUERIES = Object.freeze([
  // consumer problems (official complaint and regulatory sources answer these first)
  { theme: 'consumer_problems', q: 'eviction record' },
  { theme: 'consumer_problems', q: 'tenant screening' },
  { theme: 'consumer_problems', q: 'debt collector' },
  { theme: 'consumer_problems', q: 'SNAP denied' },
  { theme: 'consumer_problems', q: 'LIHEAP' },
  { theme: 'consumer_problems', q: 'payment reversed' },
  // financial opportunities
  { theme: 'financial_opportunities', q: 'surplus funds' },
  { theme: 'financial_opportunities', q: 'unclaimed property' },
  { theme: 'financial_opportunities', q: 'tax overage' },
  // business automation demand
  { theme: 'business_automation', q: 'invoice automation' },
  { theme: 'business_automation', q: 'client onboarding automation' },
  { theme: 'business_automation', q: 'automate follow-up emails' },
  { theme: 'business_automation', q: 'bookkeeping automation' },
  // stated unmet needs
  { theme: 'unmet_needs', q: 'is there a tool' },
  { theme: 'unmet_needs', q: 'would pay for' },
]);

/** Which source to trust first, per theme. Official datasets lead; open platforms follow. */
export const SOURCE_PRIORITY = Object.freeze({
  consumer_problems: ['cfpb', 'federal_register', 'gov_rss', 'stackexchange', 'hackernews', 'hackernews_algolia', 'github'],
  financial_opportunities: ['federal_register', 'cfpb', 'gov_rss', 'stackexchange', 'hackernews', 'hackernews_algolia'],
  business_automation: ['hackernews', 'hackernews_algolia', 'github'],
  unmet_needs: ['hackernews', 'hackernews_algolia', 'github'],
});
