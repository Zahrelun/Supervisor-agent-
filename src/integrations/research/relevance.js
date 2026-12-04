/**
 * Query relevance. Several public search APIs match any query word (GitHub
 * in particular returned unrelated issues for a two-word query), so results
 * are scored against the query that produced them. Crude stemming is enough
 * for "automate invoices" to match "automating invoice reminders".
 */
export const MIN_RELEVANCE = 0.5;
const STOP = new Set(['the', 'and', 'for', 'with', 'how', 'can', 'are', 'was', 'you', 'our', 'any', 'get', 'has', 'not', 'but', 'this', 'that', 'from', 'what', 'who', 'did']);

export const stem = (w) => (w.length > 4 ? w.replace(/(ing|ed|es|s|e)$/, '') : w);

export function tokens(text) {
  return String(text ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);
}

/** 0..1: share of query terms found in the item. Title hits count fully, body-only hits count half. */
export function relevance(item, queryText) {
  const q = [...new Set(tokens(queryText))];
  if (q.length === 0) return 1;
  const title = new Set(tokens(item.title));
  const body = new Set(tokens(item.body));
  let score = 0;
  let matched = 0;
  let titleHits = 0;
  for (const t of q) {
    if (title.has(t) || body.has(t)) matched += 1;
    if (title.has(t)) titleHits += 1;
    score += title.has(t) ? 1 : body.has(t) ? 0.5 : 0;
  }
  // A multi-word query matched by a single word, or only in the body, is noise ("automation" alone
  // matched unrelated issues in the live GitHub sample): cap below the threshold.
  if (q.length >= 2 && (matched < 2 || titleHits < 1)) return Number(Math.min(score / q.length, MIN_RELEVANCE - 0.01).toFixed(2));
  return Number(Math.min(1, score / q.length).toFixed(2));
}

/** Kinds whose server-side search is authoritative (full-text match not visible in the fields we keep). */
export const RELEVANCE_EXEMPT_KINDS = new Set(['complaint', 'regulatory']);
