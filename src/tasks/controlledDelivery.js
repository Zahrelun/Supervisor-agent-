// Test-only Make delivery outbox. Never retry dispatch after an ambiguous result.
import { DatabaseSync } from 'node:sqlite';

export const CONTROLLED_SCENARIO_ID = 7296210;
const validKey = /^[A-Za-z0-9:_-]{1,100}$/;
const validId = /^[A-Fa-f0-9-]{20,64}$/;
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

export function controlledDelivery({ dbPath, key, testRun, operation, evidence }) {
  if (testRun !== true || typeof dbPath !== 'string' || !dbPath || dbPath === ':memory:' ||
      typeof key !== 'string' || !validKey.test(key)) throw new Error('A durable test-only assignment is required.');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS controlled_deliveries (
      task_key TEXT PRIMARY KEY, state TEXT NOT NULL, reserved_at TEXT NOT NULL,
      execution_id TEXT, executed_at TEXT, notion_id TEXT, sheet_row INTEGER, verified_at TEXT
    );`);
    const task = db.prepare('SELECT * FROM controlled_tasks WHERE key=?').get(key);
    if (task?.status !== 'Completed' || !task.evidence) throw new Error('Local verification is required before delivery.');
    const row = () => db.prepare('SELECT * FROM controlled_deliveries WHERE task_key=?').get(key) ?? null;
    if (operation === 'reserve') {
      const allowed = db.prepare("INSERT INTO controlled_deliveries (task_key,state,reserved_at) VALUES (?,'Dispatching',?) ON CONFLICT(task_key) DO NOTHING")
        .run(key, new Date().toISOString()).changes === 1;
      return { allowed, scenarioId: CONTROLLED_SCENARIO_ID, task, delivery: row() };
    }
    if (operation === 'receipt') {
      if (typeof evidence?.executionId !== 'string' || !validId.test(evidence.executionId)) throw new Error('Invalid execution ID.');
      db.prepare("UPDATE controlled_deliveries SET execution_id=?,state='Awaiting verification' WHERE task_key=? AND state='Dispatching' AND execution_id IS NULL")
        .run(evidence.executionId, key);
      if (row()?.execution_id !== evidence.executionId) throw new Error('Execution receipt conflicts with the durable reservation.');
    } else if (operation === 'verify') {
      if (evidence?.scenarioId !== CONTROLLED_SCENARIO_ID || evidence.taskId !== key ||
          typeof evidence.notionId !== 'string' || !validId.test(evidence.notionId) ||
          !Number.isInteger(evidence.sheetRow) || evidence.sheetRow < 2 || !iso(evidence.executedAt) ||
          typeof evidence.executionId !== 'string' || !validId.test(evidence.executionId) ||
          evidence.status !== 'success') throw new Error('Verified Make, Notion, and Sheets evidence is required.');
      db.prepare("UPDATE controlled_deliveries SET state='Verified',executed_at=?,notion_id=?,sheet_row=?,verified_at=? WHERE task_key=? AND state='Awaiting verification' AND execution_id=?")
        .run(evidence.executedAt,evidence.notionId,evidence.sheetRow,new Date().toISOString(),key,evidence.executionId);
      const saved = row();
      if (saved?.state !== 'Verified' || saved.execution_id !== evidence.executionId ||
          saved.notion_id !== evidence.notionId || saved.sheet_row !== evidence.sheetRow ||
          saved.executed_at !== evidence.executedAt) throw new Error('Verification conflicts with the durable receipt.');
    } else if (operation !== 'inspect') throw new Error('Unknown controlled delivery operation.');
    return { scenarioId: CONTROLLED_SCENARIO_ID, task, delivery: row() };
  } finally {
    db.close();
  }
}
