import { createHash, timingSafeEqual } from 'node:crypto';

export const MAX_BODY_BYTES = 64 * 1024;

export class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

export function requireBearer(req, token) {
  if (typeof token !== 'string' || token.trim().length < 32 || /\s/.test(token)) {
    throw new RequestError(503, 'authentication_unavailable');
  }
  const presented = /^Bearer ([^\s,]+)$/i.exec(req.headers.authorization ?? '')?.[1];
  const digest = (value) => createHash('sha256').update(value).digest();
  if (!presented || !timingSafeEqual(digest(presented), digest(token))) {
    throw new RequestError(401, 'unauthorized');
  }
}

export function readJsonBytes(req) {
  const contentType = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json' || ![undefined, 'identity'].includes(req.headers['content-encoding'])) {
    throw new RequestError(415, 'unsupported_media_type');
  }
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
    throw new RequestError(413, 'payload_too_large');
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.pause();
        reject(new RequestError(413, 'payload_too_large'));
        return;
      }
      chunks.push(chunk);
    });
    req.once('end', () => resolve(Buffer.concat(chunks, size)));
    req.once('error', reject);
  });
}

export function parseJson(bytes) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new RequestError(400, 'invalid_json');
  }
}

export const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isEmail = (value) => typeof value === 'string' && value.length <= 254 &&
  /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(value);
const isText = (value, limit) => typeof value === 'string' && value.trim() !== '' && value.length <= limit;
const LEAD_KEYS = new Set(['id', 'source', 'email', 'name', 'fields', 'receivedAt']);

export function validateLead(lead) {
  if (!isRecord(lead) || Object.keys(lead).some((key) => !LEAD_KEYS.has(key)) ||
      (!lead.email && !lead.fields) ||
      (lead.email !== undefined && !isEmail(lead.email)) ||
      (lead.fields !== undefined && !isRecord(lead.fields)) ||
      (lead.id !== undefined && !isText(lead.id, 256)) ||
      (lead.name !== undefined && !isText(lead.name, 256)) ||
      (lead.source !== undefined && !['form', 'tool_completion', 'other'].includes(lead.source)) ||
      (lead.receivedAt !== undefined && (!isText(lead.receivedAt, 64) || !Number.isFinite(Date.parse(lead.receivedAt))))) {
    throw new RequestError(400, 'invalid_payload');
  }
  return lead;
}
