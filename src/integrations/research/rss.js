import { getText, SourceError, stripHtml, decodeEntities } from './http.js';
import { relevance } from './relevance.js';

/** Official government feed list. FTC feed URLs are from the FTC's own RSS page; no RSS exists there for consumer alerts. */
export const DEFAULT_GOV_FEEDS = Object.freeze([
  { name: 'ftc_consumer_protection_press', url: 'https://www.ftc.gov/feeds/press-release-consumer-protection.xml' },
  { name: 'ftc_business_blog', url: 'https://www.ftc.gov/feeds/business-blog-gd.xml' },
]);

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : '';
};

/** Minimal RSS 2.0 / Atom reader. Keeps items whose text mentions a query term (RSS has no server-side search). */
export function parseFeed(xml) {
  const blocks = [...xml.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  return blocks.map((b) => {
    const atomLinks = [...b.matchAll(/<link\b([^>]+)>/gi)].map(([, attrs]) => {
      const attribute = (name) => attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'))?.[2];
      return { href: attribute('href'), rel: attribute('rel') };
    });
    const atomLink = atomLinks.find(({ href, rel }) => href && rel === 'alternate') ??
      atomLinks.find(({ href, rel }) => href && !rel);
    return { title: stripHtml(tag(b, 'title'), 200), link: tag(b, 'link') || decodeEntities(atomLink?.href), summary: stripHtml(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content')), date: tag(b, 'pubDate') || tag(b, 'updated') || tag(b, 'published') };
  });
}

export class GovRssAdapter {
  constructor({ fetchImpl, feeds = DEFAULT_GOV_FEEDS, timeoutMs } = {}) {
    Object.assign(this, { fetchImpl, feeds, timeoutMs });
    this.name = 'gov_rss';
    this.themes = ['consumer_problems', 'financial_opportunities'];
  }

  async search({ queries, limit = 25 }) {
    const wanted = (queries ?? []).filter((q) => this.themes.includes(q.theme));
    const words = [...new Set(wanted.flatMap((q) => q.q.toLowerCase().split(/\W+/).filter((w) => w.length >= 4)))];
    const items = [];
    const diagnostics = { feedsRead: 0, entriesParsed: 0, kept: 0 };
    let failures = 0;
    for (const feed of this.feeds) {
      let xml;
      try { xml = await getText(feed.url, { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs, headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml' } }); }
      catch (error) { failures += 1; if (failures === this.feeds.length) throw error; continue; }
      if (!/<(rss|feed|rdf)/i.test(xml)) { failures += 1; if (failures === this.feeds.length) throw new SourceError('bad_response', 'not a feed'); continue; }
      diagnostics.feedsRead += 1;
      const parsedEntries = parseFeed(xml);
      diagnostics.entriesParsed += parsedEntries.length;
      let keptInFeed = 0;
      for (const e of parsedEntries) {
        if (keptInFeed >= limit) break;
        const text = `${e.title} ${e.summary}`.toLowerCase();
        if (words.length && !words.some((w) => text.includes(w))) continue;
        const best = wanted.map((w) => ({ w, r: relevance({ title: e.title, body: e.summary }, w.q) })).sort((a, b) => b.r - a.r)[0];
        const parsed = e.date ? new Date(e.date) : null;
        diagnostics.kept += 1;
        keptInFeed += 1;
        items.push({
          id: e.link, source: this.name, kind: 'news', theme: best?.w.theme ?? 'consumer_problems', query: best?.w.q ?? null,
          title: e.title, body: e.summary, url: e.link, createdAt: parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null,
          score: 0, numComments: 0, attribution: `${feed.name} (US government feed)`,
        });
      }
    }
    return { items, skippedQueries: 0, diagnostics };
  }
}
