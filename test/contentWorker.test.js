import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContentWorker, FORMATS } from '../src/workers/contentWorker.js';

const source = {
  problem: 'banks reversing payments without notice, claiming fraud detection',
  pillar: 'Legal & Financial Defense',
  link: 'https://unboundstatus.com/products/bank-error-defense-kit',
};

test('generates a tiktok caption that names the real problem and links out', () => {
  const worker = new ContentWorker();
  const piece = worker.generate(source, 'tiktok_caption');
  assert.equal(piece.format, 'tiktok_caption');
  assert.match(piece.body, /banks reversing payments/i);
  assert.match(piece.body, /unboundstatus\.com/);
});

test('generates all formats in one pass', () => {
  const worker = new ContentWorker();
  const pieces = worker.generateAll(source);
  assert.equal(pieces.length, FORMATS.length);
  assert.deepEqual(pieces.map((p) => p.format).sort(), [...FORMATS].sort());
});

test('rejects an unknown format', () => {
  const worker = new ContentWorker();
  assert.throws(() => worker.generate(source, 'carrier_pigeon'));
});

test('anonymizing an email draft strips the recipient but keeps the language', () => {
  const worker = new ContentWorker();
  const anonymized = worker.anonymizeEmailDraft({ to: 'someone@example.com', subject: 'x', body: 'y' });
  assert.equal(anonymized.to, undefined);
  assert.equal(anonymized.subject, 'x');
});
