export const PILLARS = Object.freeze({
  LEGAL: 'Legal & Financial Defense',
  BENEFITS: 'Benefits & Systems Navigation',
  HOUSING: 'Housing & Tenant Rights',
  FAMILY: 'Family & Children',
});

export const PILLAR_LIST = Object.values(PILLARS);

// Subreddits the intelligence worker scans, grouped by the pillar they map to.
export const PILLAR_SUBREDDITS = Object.freeze({
  [PILLARS.LEGAL]: ['legaladvice', 'povertyfinance'],
  [PILLARS.BENEFITS]: ['foodstamps', 'Benefits'],
  [PILLARS.HOUSING]: ['tenant', 'Landlord'],
  [PILLARS.FAMILY]: ['CPS', 'family_law'],
});

// Keyword signals used by the rule-based classifier to guess a pillar from free text.
export const PILLAR_KEYWORDS = Object.freeze({
  [PILLARS.LEGAL]: [
    'bank', 'fraud', 'debt', 'collections', 'lawsuit', 'credit report',
    'wage garnish', 'payment reversed', 'chargeback', 'repossession',
  ],
  [PILLARS.BENEFITS]: [
    'liheap', 'snap', 'ebt', 'medicaid', 'unemployment', 'benefits',
    'documentation', 'ssi', 'ssdi', 'denied',
  ],
  [PILLARS.HOUSING]: [
    'eviction', 'landlord', 'lease', 'tenant', 'rent', 'housing court', 'section 8',
  ],
  [PILLARS.FAMILY]: [
    'cps', 'custody', 'child support', 'foster', 'family court', 'visitation',
  ],
});

export function detectPillar(text) {
  if (!text) return null;
  const lower = text.toLowerCase();
  let bestPillar = null;
  let bestScore = 0;
  for (const pillar of PILLAR_LIST) {
    const score = PILLAR_KEYWORDS[pillar].reduce(
      (count, keyword) => (lower.includes(keyword) ? count + 1 : count),
      0,
    );
    if (score > bestScore) {
      bestScore = score;
      bestPillar = pillar;
    }
  }
  return bestScore > 0 ? bestPillar : null;
}
