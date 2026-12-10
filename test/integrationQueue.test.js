import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { createControlledQueue } from '../src/tasks/controlledQueue.js';
import { controlledDelivery, restoreDeliveryGuard, CONTROLLED_SCENARIO_ID } from '../src/tasks/controlledDelivery.js';
import { reconcileControlledDelivery } from '../src/tasks/reconcileControlledDelivery.js';

const token = randomBytes(32).toString('hex');
const path = '/internal/controlled-assignments';
const auth = { Authorization: 'Bearer ' + token };

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'supervisor-integration-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, 'controlled.sqlite');
}

async function listen(t, dbPath) {
  process.env.NODE_ENV = 'test';
  const { createSupervisorServer } = await import('../src/index.js');
  const server = createSupervisorServer({ env: {
    SUPERVISOR_INTERNAL_TOKEN: token,
    SUPERVISOR_FIXTURE_DB_PATH: dbPath,
  } });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const close = () => new Promise((resolve) => server.close(resolve));
  t.after(() => server.listening && close());
  const base = 'http://127.0.0.1:' + server.address().port + path;
  return { base, close };
}

async function submit(base, assignments, { headers = auth, testRun = true } = {}) {
  const response = await fetch(base, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ testRun, assignments }),
  });
  return [response.status, await response.json()];
}

async function terminal(base, key) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const response = await fetch(base + '/' + key, { headers: auth });
    assert.equal(response.status, 200);
    const status = await response.json();
    if (['Completed', 'Failed'].includes(status.status)) return status;
    await delay(100);
  }
  assert.fail('fixture did not reach a terminal state: ' + key);
}

test('one authenticated batch drains automatically and simultaneous duplicates only claim once', async (t) => {
  const dbPath = await fixture(t);
  const { base } = await listen(t, dbPath);
  const items = [{ key: 'one' }, { key: 'fail', mode: 'permanent' }, { key: 'two', mode: 'transient_once' }];
  const receipts = await Promise.all([submit(base, items), submit(base, items)]);
  assert.deepEqual(receipts.map(([status]) => status), [202, 202]);
  for (const { key } of items) {
    const matched = receipts.flatMap(([, data]) => data.receipts).filter((record) => record.key === key);
    assert.equal(matched.filter((record) => !record.duplicate).length, 1);
  }
  assert.deepEqual(await terminal(base, 'one'), { status: 'Completed', attempts: 1, worker: 'Lead Classifier' });
  assert.equal((await terminal(base, 'fail')).status, 'Failed');
  assert.deepEqual(await terminal(base, 'two'), { status: 'Completed', attempts: 2, worker: 'Lead Classifier' });

  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const events = db.prepare("SELECT kind FROM controlled_events WHERE task_key='one' ORDER BY id").all();
    assert.deepEqual(events.map((event) => event.kind).filter((kind) => kind !== 'Duplicate Blocked'),
      ['Received', 'Claimed', 'Routed', 'In Progress', 'Verified', 'Completed']);
    const row = db.prepare("SELECT evidence FROM controlled_tasks WHERE key='one'").get();
    assert.equal(JSON.parse(row.evidence).contactSent, false);
  } finally {
    db.close();
  }
});

test('startup resumes received and expired in-flight fixtures and preserves attempts', async (t) => {
  const dbPath = await fixture(t);
  const queue = createControlledQueue(dbPath);
  queue.enqueue([{ key: 'received', mode: 'success' }, { key: 'interrupted', mode: 'success' }]);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("UPDATE controlled_tasks SET status='In Progress',attempts=1 WHERE key='interrupted'");
    db.prepare('INSERT INTO controlled_leases VALUES (?,?,?)').run('interrupted', 'previous-process', 0);
  } finally {
    db.close();
  }
  const first = await listen(t, dbPath);
  assert.equal((await terminal(first.base, 'received')).attempts, 1);
  assert.equal((await terminal(first.base, 'interrupted')).attempts, 2);
  await first.close();

  const second = await listen(t, dbPath);
  assert.deepEqual(await submit(second.base, [{ key: 'interrupted' }]),
    [202, { receipts: [{ key: 'interrupted', duplicate: true }] }]);
  assert.equal((await terminal(second.base, 'interrupted')).attempts, 2);
});

test('missing authorization, unavailable database and conflicting replay fail closed', async (t) => {
  const dbPath = await fixture(t);
  const { base } = await listen(t, dbPath);
  assert.equal((await submit(base, [{ key: 'no-write' }], { headers: {} }))[0], 401);
  assert.equal((await fetch(base + '/no-write')).status, 401);
  assert.equal((await submit(base, [{ key: 'no-write' }], { testRun: false }))[0], 400);
  assert.equal((await fetch(base + '/no-write', { headers: auth })).status, 404);
  assert.equal((await submit(base, [{ key: 'existing' }]))[0], 202);
  assert.equal((await submit(base, [{ key: 'rolled-back' }, { key: 'existing', mode: 'permanent' }]))[0], 409);
  assert.equal((await fetch(base + '/rolled-back', { headers: auth })).status, 404);

  const missing = await listen(t, undefined);
  assert.equal((await submit(missing.base, [{ key: 'unavailable' }]))[0], 503);
  const logs = t.mock.method(console, 'error', () => {});
  const offline = await listen(t, join(dbPath, 'directory-missing.sqlite'));
  assert.deepEqual(await submit(offline.base, [{ key: 'unavailable' }]),
    [503, { error: 'fixture_queue_unavailable' }]);
  assert.ok(logs.mock.calls.every((call) => !JSON.stringify(call.arguments).includes(dbPath)));
});

test('failed provider run and incomplete history leave an ambiguous reservation closed after restart', async (t) => {
  const dbPath = await fixture(t);
  const controlDir = await mkdtemp(join(tmpdir(), 'supervisor-integration-control-'));
  t.after(() => rm(controlDir, { recursive: true, force: true, maxRetries: 5 }));
  const controlPath = join(controlDir, 'control.sqlite');
  const pageId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const binding = { scenarioId: CONTROLLED_SCENARIO_ID, notionId: pageId, sheetRow: 3 };
  const options = { dbPath, controlPath, key: 'delivery', testRun: true, binding };
  assert.equal(restoreDeliveryGuard({ ...options, operation: 'enroll' }).state, 'Fixture Enrolled');
  const first = await listen(t, dbPath);
  await submit(first.base, [{ key: 'delivery' }]);
  await terminal(first.base, 'delivery');
  const access = (operation) => controlledDelivery({ ...options, operation });
  const reservation = access('reserve');
  assert.equal(reservation.allowed, true);
  await first.close();

  const second = await listen(t, dbPath);
  await submit(second.base, [{ key: 'delivery' }]);
  assert.equal(access('reserve').allowed, false);
  const providerEvidence = {
    key: 'delivery',
    delivery: access('inspect').delivery,
    historyComplete: true,
    notionRows: [{ taskId: 'delivery', pageId, testRun: true, status: 'Completed' }],
    runs: [{ scenarioId: CONTROLLED_SCENARIO_ID, notionId: pageId, executionId: 'b'.repeat(32),
      executedAt: reservation.delivery.reserved_at, status: 'error', sheetRow: 3 }],
    sheetRows: [],
  };
  assert.equal(reconcileControlledDelivery(providerEvidence).reason, 'MAKE_RESULT_NOT_CONFIRMED');
  assert.equal(reconcileControlledDelivery({ ...providerEvidence, historyComplete: false }).state, 'Needs Manual Review');
  assert.equal(access('reserve').allowed, false);
  assert.equal((await terminal(second.base, 'delivery')).attempts, 1);
});
