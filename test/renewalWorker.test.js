import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryCrm } from '../src/integrations/crm.js';
import { RenewalWorker } from '../src/workers/renewalWorker.js';

function daysFromNow(now, days) {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

test('sends a 30-day notice for licenses approaching expiry, once', () => {
  const now = new Date('2026-08-04T00:00:00Z');
  const crm = new InMemoryCrm();
  crm.upsertLicense({
    id: 'lic-1', email: 'a@example.com', productId: 'liheap-doc-explainer',
    status: 'active', expiresAt: daysFromNow(now, 20),
  });
  const worker = new RenewalWorker({ crm });

  const first = worker.run(now);
  assert.equal(first.thirtyDayNotices.length, 1);

  const second = worker.run(now);
  assert.equal(second.thirtyDayNotices.length, 0, 'should not re-notify once sent');
});

test('sends a final notice 7 days past expiry and marks the license lapsed', () => {
  const now = new Date('2026-08-04T00:00:00Z');
  const crm = new InMemoryCrm();
  crm.upsertLicense({
    id: 'lic-2', email: 'b@example.com', productId: 'eviction-data-suppression-kit',
    status: 'active', expiresAt: daysFromNow(now, -3),
  });
  const worker = new RenewalWorker({ crm });

  const result = worker.run(now);
  assert.equal(result.finalNotices.length, 1);
  assert.equal(crm.getLicense('lic-2').status, 'lapsed');
});

test('archives a license that never renewed after the final notice window', () => {
  const now = new Date('2026-08-04T00:00:00Z');
  const crm = new InMemoryCrm();
  crm.upsertLicense({
    id: 'lic-3', email: 'c@example.com', productId: 'liheap-doc-explainer',
    status: 'lapsed', expiresAt: daysFromNow(now, -10),
    finalNoticeSentAt: daysFromNow(now, -5),
  });
  const worker = new RenewalWorker({ crm });

  const result = worker.run(now);
  assert.equal(result.archived.length, 1);
  assert.equal(crm.getLicense('lic-3').status, 'archived');
});

test('recordRenewal resets the clock and clears notice flags', () => {
  const now = new Date('2026-08-04T00:00:00Z');
  const crm = new InMemoryCrm();
  crm.upsertLicense({
    id: 'lic-4', email: 'd@example.com', productId: 'liheap-doc-explainer',
    status: 'lapsed', expiresAt: daysFromNow(now, -2), finalNoticeSentAt: daysFromNow(now, -1),
  });
  const worker = new RenewalWorker({ crm });

  const renewed = worker.recordRenewal('lic-4', now);
  assert.equal(renewed.status, 'active');
  assert.equal(renewed.finalNoticeSentAt, null);
  assert.ok(new Date(renewed.expiresAt) > now);
});
