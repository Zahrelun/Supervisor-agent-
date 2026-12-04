import { getJson, SourceError, isoDate, daysAgo, selectQueries } from './http.js';

const BASE = 'https://www.consumerfinance.gov/data-research/consumer-complaints/search/api/v1/';

/**
 * CFPB Consumer Complaint Database search API.
 * Verified against the CFPB's own swagger-config.yaml (cfpb/ccdb5-api): base
 * path above; parameters search_term, field (enum company|all), size (1-100),
 * sort, date_received_min, no_aggs; hits.total.value; license CC0. The CFPB
 * page also says: "All complaint data we publish is freely available for
 * anyone to use, analyze, and build on."
 *
 * Privacy design: this adapter never requests or keeps narratives, companies,
 * ZIP codes or states. It keeps only product, issue and received date, plus a
 * transient id used for de-duplication. Items have no URL. The Intelligence
 * worker reduces them to group counts and never outputs an individual
 * complaint. Nothing here is used to contact a complainant.
 */
export class CfpbAdapter {
  constructor({ fetchImpl, lookbackDays = 60, maxQueries = 6, timeoutMs } = {}) {
    Object.assign(this, { fetchImpl, lookbackDays, maxQueries, timeoutMs });
    this.name = 'cfpb';
    this.themes = ['consumer_problems', 'financial_opportunities'];
  }

  async search({ queries, limit = 25, now = new Date() }) {
    const { run, skipped } = selectQueries(queries, this.themes, this.maxQueries);
    const items = [];
    const queryTotals = [];
    for (const { q, theme } of run) {
      const params = new URLSearchParams({ search_term: q, field: 'all', size: String(Math.min(limit, 100)), sort: 'created_date_desc', no_aggs: 'true', date_received_min: isoDate(daysAgo(now, this.lookbackDays)) });
      const data = await getJson(`${BASE}?${params}`, { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs });
      const hits = data?.hits?.hits;
      if (!Array.isArray(hits)) throw new SourceError('bad_response', 'unexpected response shape');
      const total = data.hits.total;
      queryTotals.push({ source: this.name, query: q, totalMatches: Number.isFinite(total?.value) ? total.value : Number.isFinite(total) ? total : null });
      for (const hit of hits) {
        const s = hit._source ?? {};
        items.push({
          id: String(s.complaint_id ?? hit._id), source: this.name, kind: 'complaint', theme, query: q,
          title: `${s.product ?? 'Complaint'}: ${s.issue ?? 'issue not stated'}`.slice(0, 200),
          body: '', url: null, createdAt: s.date_received ?? null, score: 0, numComments: 0,
          attribution: 'CFPB Consumer Complaint Database (CC0), aggregate use only',
        });
      }
    }
    return { items, skippedQueries: skipped, queryTotals };
  }
}
