import { getJson, SourceError, isoDate, daysAgo, selectQueries } from './http.js';

const BASE = 'https://www.consumerfinance.gov/data-research/consumer-complaints/search/api/v1/';

/**
 * CFPB Consumer Complaint Database search API. The CFPB page states: "All
 * complaint data we publish is freely available for anyone to use, analyze,
 * and build on." No key or rate limit is stated on the pages read, and the
 * API parameter docs did not render here, so the request shape below follows
 * the public docs from memory and is not verified live from this sandbox.
 * Policy: complaint narratives are used only as aggregate problem signals.
 * Nothing in this adapter or its output is used to contact a complainant.
 */
export class CfpbAdapter {
  constructor({ fetchImpl, lookbackDays = 60, maxQueries = 6, timeoutMs } = {}) {
    Object.assign(this, { fetchImpl, lookbackDays, maxQueries, timeoutMs });
    this.name = 'cfpb';
    this.themes = ['consumer_problems', 'financial_opportunities'];
  }

  async search({ queries, limit = 10, now = new Date() }) {
    const { run, skipped } = selectQueries(queries, this.themes, this.maxQueries);
    const items = [];
    for (const { q, theme } of run) {
      const params = new URLSearchParams({ search_term: q, field: 'complaint_what_happened', size: String(limit), sort: 'created_date_desc', has_narrative: 'true', no_aggs: 'true', date_received_min: isoDate(daysAgo(now, this.lookbackDays)) });
      const data = await getJson(`${BASE}?${params}`, { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs });
      const hits = data?.hits?.hits;
      if (!Array.isArray(hits)) throw new SourceError('bad_response', 'unexpected response shape');
      for (const hit of hits) {
        const s = hit._source ?? {};
        const id = String(s.complaint_id ?? hit._id);
        items.push({
          id, source: this.name, kind: 'complaint', theme,
          title: `${s.product ?? 'Complaint'}: ${s.issue ?? 'issue not stated'}`.slice(0, 200),
          body: String(s.complaint_what_happened ?? '').slice(0, 1500),
          url: `https://www.consumerfinance.gov/data-research/consumer-complaints/search/detail/${id}`,
          createdAt: s.date_received ?? null, score: 0, numComments: 0,
          attribution: 'CFPB Consumer Complaint Database (consumerfinance.gov). Not a statistical sample; narratives are consumer-submitted and unverified',
        });
      }
    }
    return { items, skippedQueries: skipped };
  }
}
