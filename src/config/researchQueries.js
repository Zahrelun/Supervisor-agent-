/**
 * Default research queries by theme. Themes decide which adapters answer
 * (each adapter declares the themes it supports). Edit here, not in adapters.
 */
export const RESEARCH_QUERIES = Object.freeze([
  { theme: 'consumer_problems', q: 'eviction record' },
  { theme: 'consumer_problems', q: 'tenant screening' },
  { theme: 'consumer_problems', q: 'debt collector' },
  { theme: 'consumer_problems', q: 'SNAP denied' },
  { theme: 'consumer_problems', q: 'LIHEAP' },
  { theme: 'consumer_problems', q: 'payment reversed' },
  { theme: 'financial_opportunities', q: 'surplus funds' },
  { theme: 'financial_opportunities', q: 'unclaimed property' },
  { theme: 'business_automation', q: 'automate invoices' },
  { theme: 'business_automation', q: 'workflow automation small business' },
  { theme: 'business_automation', q: 'no-code automation' },
]);
