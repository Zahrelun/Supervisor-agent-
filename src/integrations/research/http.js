/**
 * Shared HTTP helpers for research adapters. Only documented public API
 * endpoints and RSS feeds are called, always with an identifying User-Agent,
 * a timeout and a response-size cap. Nothing here scrapes HTML pages or
 * works around access controls: a 403/429/503 is reported, never bypassed.
 */
export const USER_AGENT = 'supervisor-agent-research/1.0 (contact: admin@useeitllc.com)';

export class SourceError extends Error {
  /** @param {'timeout'|'network'|'rate_limited'|'quota_exhausted'|'http_error'|'bad_response'} code */
  constructor(code, message, { transient = false, retryAfterMs = null, status = null } = {}) {
    super(message);
    this.name = 'SourceError';
    this.code = code;
    this.transient = transient;
    this.retryAfterMs = retryAfterMs;
    this.status = status;
  }
}

async function request(url, { fetchImpl = globalThis.fetch, headers = {}, timeoutMs = 10000, maxBytes = 2_000_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, ...headers }, signal: controller.signal, redirect: 'error',
    });
    if (response.status === 429 || response.status === 503) {
      const retryAfter = response.headers.get('retry-after');
      const seconds = /^\d+$/.test(retryAfter ?? '') ? Number(retryAfter) : null;
      throw new SourceError('rate_limited', `HTTP ${response.status}`, {
        transient: true, status: response.status,
        retryAfterMs: Number.isSafeInteger(seconds) ? seconds * 1000 : null,
      });
    }
    if (!response.ok) {
      throw new SourceError('http_error', `HTTP ${response.status}`, {
        transient: response.status >= 500, status: response.status,
      });
    }
    if (Number(response.headers.get('content-length')) > maxBytes) {
      throw new SourceError('bad_response', 'response too large');
    }

    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > maxBytes) throw new SourceError('bad_response', 'response too large');
      text += decoder.decode(chunk, { stream: true });
    }
    return text + decoder.decode();
  } catch (error) {
    if (error instanceof SourceError) throw error;
    if (controller.signal.aborted) {
      throw new SourceError('timeout', `timed out after ${timeoutMs}ms`, { transient: true });
    }
    const code = error?.cause?.code;
    const reason = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET'].includes(code) ? code : 'unavailable';
    throw new SourceError('network', `network error: ${reason}`, { transient: true });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export async function getJson(url, options = {}) {
  const text = await request(url, { ...options, headers: { Accept: 'application/json', ...(options.headers ?? {}) } });
  try { return JSON.parse(text); } catch { throw new SourceError('bad_response', 'response was not valid JSON'); }
}

export const getText = (url, options = {}) => request(url, options);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

export function stripHtml(html, max = 1500) {
  return decodeEntities(String(html ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, max);
}

export const isoDate = (date) => date.toISOString().slice(0, 10);
export const daysAgo = (now, days) => new Date(now.getTime() - days * 86_400_000);

/** Adapters accept only the queries whose theme they support, capped per run so request budgets are predictable. */
export function selectQueries(queries, themes, max) {
  const matching = (queries ?? []).filter((q) => themes.includes(q.theme));
  return { run: matching.slice(0, max), skipped: Math.max(0, matching.length - max) };
}
