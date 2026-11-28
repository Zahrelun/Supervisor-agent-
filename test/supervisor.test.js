import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Supervisor } from '../src/supervisor/supervisor.js';

test('classifies a benefits lead by keyword and sets a plausible tone', () => {
  const supervisor = new Supervisor();
  const result = supervisor.classify({
    id: 'lead-1',
    source: 'form',
    email: 'a@example.com',
    fields: { message: "I got denied for LIHEAP and I'm not sure why, the documentation is confusing." },
    receivedAt: new Date().toISOString(),
  });

  assert.equal(result.pillar, 'Benefits & Systems Navigation');
  assert.equal(result.routeTo, 'lead_classifier');
  assert.equal(result.tone, 'educational');
});

test('flags leads with no usable contact info or fields for manual review', () => {
  const supervisor = new Supervisor();
  const result = supervisor.classify({ id: 'lead-2', source: 'form', receivedAt: new Date().toISOString() });
  assert.equal(result.routeTo, 'flag_for_manual_review');
});

test('detects urgency signals over the top of pillar keywords', () => {
  const supervisor = new Supervisor();
  const result = supervisor.classify({
    id: 'lead-3',
    source: 'form',
    email: 'b@example.com',
    fields: { message: 'My landlord gave me an eviction notice and my court date is tomorrow.' },
    receivedAt: new Date().toISOString(),
  });

  assert.equal(result.pillar, 'Housing & Tenant Rights');
  assert.equal(result.tone, 'urgent');
});
