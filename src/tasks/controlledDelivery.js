// Test-only Make delivery outbox. Never retry dispatch after an ambiguous result.
import { DatabaseSync } from 'node:sqlite';

export const CONTROLLED_SCENARIO_ID = 7296210;
export const CANONICAL_INTAKE_TEST_ID = 7301455;
export const CANONICAL_INTAKE_TEST_KEY = 'DOTTY-T012-NOTION-INTAKE-001';
const scenarioFor = key => key === CANONICAL_INTAKE_TEST_KEY
  ? CANONICAL_INTAKE_TEST_ID : CONTROLLED_SCENARIO_ID;
const validKey = /^[A-Za-z0-9:_-]{1,100}$/;
const validId = /^[A-Fa-f0-9-]{20,64}$/;
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

export function controlledDelivery({ dbPath, key, testRun, operation, evidence }) {
  if (testRun !== true || typeof dbPath !== 'string' || !dbPath || dbPath === ':memory:' ||
      typeof key !== 'string' || !validKey.test(key)) throw new Error('A durable test-only assignment is required.');
  const scenarioId = scenarioFor(key);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS controlled_deliveries (
      task_key TEXT PRIMARY KEY, state TEXT NOT NULL, reserved_at TEXT NOT NULL,
      execution_id TEXT, executed_at TEXT, notion_id TEXT, sheet_row INTEGER, verified_at TEXT,
      scenario_id INTEGER NOT NULL DEFAULT 7296210
    );`);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!db.prepare('PRAGMA table_info(controlled_deliveries)').all().some(column => column.name === 'scenario_id')) {
        db.exec('ALTER TABLE controlled_deliveries ADD COLUMN scenario_id INTEGER NOT NULL DEFAULT 7296210');
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    const task = db.prepare('SELECT * FROM controlled_tasks WHERE key=?').get(key);
    if (task?.status !== 'Completed' || !task.evidence) throw new Error('Local verification is required before delivery.');
    const row = () => db.prepare('SELECT * FROM controlled_deliveries WHERE task_key=?').get(key) ?? null;
    if (row() && row().scenario_id !== scenarioId) {
      throw new Error('The prior reservation is bound to a different scenario. Review without resending.');
    }
    if (operation === 'reserve') {
      const allowed = db.prepare("INSERT INTO controlled_deliveries (task_key,state,reserved_at,scenario_id) VALUES (?,'Dispatching',?,?) ON CONFLICT(task_key) DO NOTHING")
        .run(key, new Date().toISOString(), scenarioId).changes === 1;
      return { allowed, scenarioId, task, delivery: row() };
    }
    if (operation === 'receipt') {
      if (typeof evidence?.executionId !== 'string' || !validId.test(evidence.executionId)) throw new Error('Invalid execution ID.');
      db.prepare("UPDATE controlled_deliveries SET execution_id=?,state='Awaiting verification' WHERE task_key=? AND state='Dispatching' AND execution_id IS NULL")
        .run(evidence.executionId, key);
      if (row()?.execution_id !== evidence.executionId) throw new Error('Execution receipt conflicts with the durable reservation.');
    } else if (operation === 'verify') {
      if (evidence?.scenarioId !== scenarioId || evidence.taskId !== key ||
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
    return { scenarioId, task, delivery: row() };
  } finally {
    db.close();
  }
}
