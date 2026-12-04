import { isAbsolute } from 'node:path';
import { openControlledAssignments, runControlledAssignment } from './controlledAssignment.js';

const BATCH_SIZE = 20;

/** Queue and recover local fixtures using the same state and leases as the controlled runner. */
export function createControlledQueue(dbPath) {
  if (!dbPath || !isAbsolute(dbPath)) return null;
  let draining = false;

  function withDatabase(fn) {
    const db = openControlledAssignments(dbPath);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  }

  return {
    enqueue(items) {
      return withDatabase((db) => {
        const receive = db.prepare(`INSERT INTO controlled_tasks (key,mode,status,started)
          VALUES (?,?,'Received',?) ON CONFLICT(key) DO NOTHING`);
        const read = db.prepare('SELECT mode FROM controlled_tasks WHERE key=?');
        const event = db.prepare('INSERT INTO controlled_events (task_key,kind,at) VALUES (?,?,?)');
        const now = new Date().toISOString();
        db.exec('BEGIN IMMEDIATE');
        try {
          const receipts = [];
          for (const { key, mode } of items) {
            const inserted = receive.run(key, mode, now).changes === 1;
            if (!inserted && read.get(key).mode !== mode) {
              db.exec('ROLLBACK');
              return null;
            }
            event.run(key, inserted ? 'Received' : 'Duplicate Blocked', now);
            receipts.push({ key, duplicate: !inserted });
          }
          db.exec('COMMIT');
          return receipts;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      });
    },

    status(key) {
      return withDatabase((db) => db.prepare(`SELECT status,attempts,worker FROM controlled_tasks WHERE key=?`)
        .get(key));
    },

    async drain() {
      if (draining) return;
      draining = true;
      try {
        const pending = withDatabase((db) => db.prepare(`SELECT t.key,t.mode
          FROM controlled_tasks t LEFT JOIN controlled_leases l ON t.key=l.task_key
          WHERE t.status IN ('Received','Routed','In Progress') AND (l.expires IS NULL OR l.expires<=?)
          ORDER BY t.rowid LIMIT ?`).all(Date.now(), BATCH_SIZE));
        for (const job of pending) await runControlledAssignment({ dbPath, ...job, testRun: true });
      } finally {
        draining = false;
      }
    },
  };
}
