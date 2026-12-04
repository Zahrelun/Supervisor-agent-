import { getJson, SourceError, isoDate, daysAgo, stripHtml, selectQueries } from './http.js';

/**
 * Federal Register API v1. Official page: "No API keys are needed"; no rate
 * limit stated; pagination stops at the first 2,000 results (use date ranges).
 * Reuse verified: the OFR FAQ says no permission is needed to reproduce or
 * republish Federal Register content (1 CFR 2.6) and GPO policy says U.S.
 * Government works are not copyrighted.
 * Signals here are regulatory changes (emerging demand), not consumer posts.
 */
export class FederalRegisterAdapter {
  constructor({ fetchImpl, lookbackDays = 60, maxQueries = 6, timeoutMs } = {}) {
    Object.assign(this, { fetchImpl, lookbackDays, maxQueries, timeoutMs });
    this.name = 'federal_register';
    this.themes = ['consumer_problems', 'financial_opportunities'];
  }

  async search({ queries, limit = 10, now = new Date() }) {
    const { run, skipped } = selectQueries(queries, this.themes, this.maxQueries);
    const items = [];
    for (const { q, theme } of run) {
      const params = new URLSearchParams({ 'conditions[term]': q, order: 'newest', per_page: String(limit), 'conditions[publication_date][gte]': isoDate(daysAgo(now, this.lookbackDays)) });
      for (const f of ['title', 'abstract', 'html_url', 'publication_date', 'document_number', 'type', 'agencies']) params.append('fields[]', f);
      const data = await getJson(`https://www.federalregister.gov/api/v1/documents.json?${params}`, { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs });
      if (!Array.isArray(data?.results)) throw new SourceError('bad_response', 'unexpected response shape');
      for (const d of data.results) {
        const agencies = (d.agencies ?? []).map((a) => a.name ?? a.raw_name).filter(Boolean).join(', ');
        items.push({
          id: String(d.document_number), source: this.name, kind: 'regulatory', theme, query: q,
          title: stripHtml(d.title, 200), body: stripHtml(`${d.type ?? ''} ${agencies}. ${d.abstract ?? ''}`),
          url: d.html_url, createdAt: d.publication_date ? `${d.publication_date}T00:00:00.000Z` : null, score: 0, numComments: 0,
          attribution: 'Federal Register (federalregister.gov), Office of the Federal Register',
        });
      }
    }
    return { items, skippedQueries: skipped };
  }
}
