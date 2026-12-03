// T-012 proof: explicit local fixture only. No credentials or outbound actions.
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Supervisor } from '../supervisor/supervisor.js';
import { LeadClassifier } from '../workers/leadClassifier.js';

const fixtureModes = new Set(['success', 'transient_once', 'transient_always', 'permanent']);
const clock = () => new Date().toISOString();

export async function runControlledAssignment({ dbPath, key, testRun, mode = 'success', leaseMs = 30000 }) {
  if (testRun !== true || typeof key !== 'string' || !/^[A-Za-z0-9:_-]{1,100}$/.test(key)
    || !Number.isInteger(leaseMs) || leaseMs < 100 || leaseMs > 300000 || !fixtureModes.has(mode) || typeof dbPath !== 'string' || !dbPath || dbPath === ':memory:') {
    throw new Error('Explicit test mode, durable database path, and a valid fixture key are required.');
  }
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS controlled_tasks (
        key TEXT PRIMARY KEY, mode TEXT NOT NULL, status TEXT NOT NULL,
        worker TEXT, attempts INTEGER NOT NULL DEFAULT 0,
        started TEXT NOT NULL, finished TEXT, evidence TEXT, error TEXT
      );
      CREATE TABLE IF NOT EXISTS controlled_leases (
        task_key TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS controlled_events (
        id INTEGER PRIMARY KEY, task_key TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL
      );`);
    const read = () => db.prepare('SELECT * FROM controlled_tasks WHERE key=?').get(key);
    const event = kind => db.prepare('INSERT INTO controlled_events (task_key,kind,at) VALUES (?,?,?)')
      .run(key, kind, clock());
    const owner = randomUUID();
    const claim = () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const inserted = db.prepare("INSERT INTO controlled_tasks (key,mode,status,started) VALUES (?,?,'Received',?) ON CONFLICT(key) DO NOTHING")
          .run(key, mode, clock()).changes === 1;
        const previous = read();
        const lease = db.prepare('SELECT expires FROM controlled_leases WHERE task_key=?').get(key);
        const unfinished = ['Received', 'Routed', 'In Progress'].includes(previous.status);
        const recovered = !inserted && unfinished && previous.mode === mode && (!lease || lease.expires <= Date.now());
        if (inserted || recovered) {
          db.prepare('INSERT INTO controlled_leases VALUES (?,?,?) ON CONFLICT(task_key) DO UPDATE SET owner=excluded.owner,expires=excluded.expires')
            .run(key, owner, Date.now() + leaseMs);
        }
        event(inserted ? 'Received' : recovered ? 'Interrupted fixture reclaimed' : 'Duplicate Blocked');
        db.exec('COMMIT');
        return inserted || recovered;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    };
    if (!claim()) return { duplicate: true, conflict: read().mode !== mode, task: read() };

    // Fencing: every state update checks its owner in the same SQLite statement.
    const fenced = (sql, ...args) => db.prepare(sql
      + ' WHERE key=? AND EXISTS (SELECT 1 FROM controlled_leases WHERE task_key=? AND owner=?)')
      .run(...args, key, key, owner).changes === 1;
    const renew = () => db.prepare('UPDATE controlled_leases SET expires=? WHERE task_key=? AND owner=?')
      .run(Date.now() + leaseMs, key, owner).changes === 1;
    const superseded = () => ({ duplicate: true, superseded: true, task: read() });

    const supervisor = new Supervisor();
    const worker = new LeadClassifier();
    const task = supervisor.classify({
      id: 'fixed-fixture', source: 'form',
      fields: { message: 'I got denied for LIHEAP and the documentation is confusing.' },
      receivedAt: clock(),
    });
    const finish = (status, error, evidence = null) => {
      if (!fenced('UPDATE controlled_tasks SET status=?,error=?,evidence=?,finished=?',
        status, error, evidence, clock())) return superseded();
      if (status === 'Completed') event('Verified');
      return { duplicate: false, task: read() };
    };
    if (task.routeTo !== 'lead_classifier') return finish('Failed', 'UNEXPECTED_ROUTE');
    if (!fenced("UPDATE controlled_tasks SET worker='Lead Classifier',status='Routed'")) return superseded();
    const attempts = read().attempts;
    if (attempts >= 3) return finish('Failed', 'FIXTURE_RETRY_LIMIT');
    for (let attempt = attempts + 1; attempt <= 3; attempt++) {
      if (!renew() || !fenced("UPDATE controlled_tasks SET status='In Progress',attempts=attempts+1")) return superseded();
      if (mode === 'permanent') return finish('Failed', 'FIXTURE_PERMANENT');
      if (mode === 'transient_always' || (mode === 'transient_once' && attempt === 1)) {
        event('Fixture transient failure');
        if (attempt === 3) return finish('Failed', 'FIXTURE_RETRY_LIMIT');
        await new Promise(resolve => setTimeout(resolve, 10 * (2 ** (attempt - 1))));
        continue;
      }
      let result;
      try { result = await worker.classify(task); }
      catch { return finish('Failed', 'FIXTURE_WORKER_ERROR'); }
      if (result.product?.id !== 'liheap-doc-explainer' || result.pillar !== 'Benefits & Systems Navigation') {
        return finish('Failed', 'FIXTURE_VERIFICATION_FAILED');
      }
      return finish('Completed', null, JSON.stringify({
        productId: result.product.id, pillar: result.pillar, contactSent: false,
      }));
    }
  } finally {
    db.close();
  }
}
