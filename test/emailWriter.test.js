import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EmailWriter } from '../src/workers/emailWriter.js';

const classifierOutput = {
  rawLead: { email: 'renter@example.com' },
  pillar: 'Benefits & Systems Navigation',
  pillarOverridden: false,
  problem: 'confused about LIHEAP documentation requirements',
  product: { id: 'liheap-doc-explainer', name: 'LIHEAP Documentation Explainer' },
  tone: 'educational',
  nextAction: 'send_email',
};

test('drafts an email under the 150-word limit with no greeting fluff', () => {
  const writer = new EmailWriter();
  const draft = writer.draft(classifierOutput);

  const wordCount = draft.body.split(/\s+/).filter(Boolean).length;
  assert.ok(wordCount <= 150, `expected <=150 words, got ${wordCount}`);
  assert.doesNotMatch(draft.body, /we're excited to help/i);
  assert.doesNotMatch(draft.body, /thank you for reaching out/i);
  assert.equal(draft.to, 'renter@example.com');
});

test('high-confidence leads are flagged wouldAutoSend but stay draft-only (D-005)', () => {
  const writer = new EmailWriter();
  const draft = writer.draft(classifierOutput);
  assert.equal(draft.mode, 'draft');
  assert.equal(draft.wouldAutoSend, true);
});

test('falls back to draft mode when the pillar had to be overridden', () => {
  const writer = new EmailWriter();
  const draft = writer.draft({ ...classifierOutput, product: null, pillarOverridden: true });
  assert.equal(draft.mode, 'draft');
});
