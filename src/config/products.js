import { PILLARS } from './pillars.js';

export const PRODUCTS = Object.freeze([
  {
    id: 'liheap-doc-explainer',
    name: 'LIHEAP Documentation Explainer',
    pillar: PILLARS.BENEFITS,
    priceCents: 1900,
    keywords: ['liheap', 'utility bill', 'documentation', 'heating assistance'],
  },
  {
    id: 'snap-denial-appeal-kit',
    name: 'SNAP Denial Appeal Kit',
    pillar: PILLARS.BENEFITS,
    priceCents: 2900,
    keywords: ['snap', 'ebt', 'food stamps', 'appeal', 'denied'],
  },
  {
    id: 'eviction-data-suppression-kit',
    name: 'Eviction Data Suppression Kit',
    pillar: PILLARS.HOUSING,
    priceCents: 4900,
    keywords: ['eviction record', 'tenant screening', 'background check', 'dispute letter'],
  },
  {
    id: 'lease-defense-guide',
    name: 'Lease Defense Guide',
    pillar: PILLARS.HOUSING,
    priceCents: 2400,
    keywords: ['lease', 'landlord', 'rent increase', 'illegal eviction'],
  },
  {
    id: 'debt-collector-response-kit',
    name: 'Debt Collector Response Kit',
    pillar: PILLARS.LEGAL,
    priceCents: 3400,
    keywords: ['debt collector', 'collections', 'wage garnish', 'lawsuit'],
  },
  {
    id: 'custody-paperwork-navigator',
    name: 'Custody Paperwork Navigator',
    pillar: PILLARS.FAMILY,
    priceCents: 3900,
    keywords: ['custody', 'family court', 'visitation', 'child support'],
  },
]);

export function findProductByKeywords(text, pillar) {
  if (!text) return null;
  const lower = text.toLowerCase();
  const candidates = pillar ? PRODUCTS.filter((p) => p.pillar === pillar) : PRODUCTS;

  let best = null;
  let bestScore = 0;
  for (const product of candidates) {
    const score = product.keywords.reduce(
      (count, keyword) => (lower.includes(keyword) ? count + 1 : count),
      0,
    );
    if (score > bestScore) {
      bestScore = score;
      best = product;
    }
  }
  return bestScore > 0 ? best : null;
}

export function findProductById(id) {
  return PRODUCTS.find((p) => p.id === id) ?? null;
}
