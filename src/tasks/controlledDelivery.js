// Test-only Make delivery outbox. Never retry dispatch after an ambiguous result.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, existsSync, lstatSync, openSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export const CONTROLLED_SCENARIO_ID = 7296210;
export const CANONICAL_INTAKE_TEST_ID = 7301455;
export const CANONICAL_INTAKE_TEST_KEY = 'DOTTY-T012-NOTION-INTAKE-001';
const scenarioFor = key => key === CANONICAL_INTAKE_TEST_KEY
  ? CANONICAL_INTAKE_TEST_ID : CONTROLLED_SCENARIO_ID;
const validKey = /^[A-Za-z0-9:_-]{1,100}$/;
const validId = /^[A-Fa-f0-9-]{20,64}$/;
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

// Keep the unguarded SQL primitive module-private, including for CLI callers.
export function controlledDelivery({ dbPath, key, testRun, operation, evidence, controlPath, binding } = {}) {
  if (operation === 'reserve') {
    return restoreDeliveryGuard({ dbPath, key, testRun, operation, controlPath, binding });
  }
  return localDelivery({ dbPath, key, testRun, operation, evidence });
}

function localDelivery({ dbPath, key, testRun, operation, evidence, binding }) {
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
    if (task?.status !== 'Completed' || !task.evidence) throw Object.assign(new Error('Local verification is required before delivery.'), { code:'LOCAL_VERIFICATION_REQUIRED' });
    const row = () => db.prepare('SELECT * FROM controlled_deliveries WHERE task_key=?').get(key) ?? null;
    if (row() && row().scenario_id !== scenarioId) {
      throw new Error('The prior reservation is bound to a different scenario. Review without resending.');
    }
    if (operation === 'reserve') {
      const allowed = db.prepare("INSERT INTO controlled_deliveries (task_key,state,reserved_at,scenario_id,notion_id,sheet_row) VALUES (?,'Dispatching',?,?,?,?) ON CONFLICT(task_key) DO NOTHING")
        .run(key, new Date().toISOString(), scenarioId, binding.notionId, binding.sheetRow).changes === 1;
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
      const reserved = row();
      if ((reserved?.notion_id && reserved.notion_id.toLowerCase() !== evidence.notionId.toLowerCase()) ||
          (reserved?.sheet_row && reserved.sheet_row !== evidence.sheetRow)) {
        throw new Error('Provider evidence conflicts with the reserved destination.');
      }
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

// Independent restore fence for the controlled test outbox. No provider client.
const uuid = x => typeof x === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x) ? x.toLowerCase() : null;
const execution = x => typeof x === 'string' && /^[a-f0-9]{32}$/i.test(x);
const denial = reason => ({allowed:false,state:'Needs Manual Review',reason});
function pathFor(value) {
  if (typeof value !== 'string' || !isAbsolute(value)) throw new Error('Absolute path required');
  const path = resolve(realpathSync(dirname(value)),basename(value));
  if (existsSync(path) && !lstatSync(path).isFile()) throw new Error('Expected a regular file');
  return path;
}
const pathsOverlap = (a,b) => [relative(a,b),relative(b,a)]
  .some(r=>r==='' || (r!=='..' && !r.startsWith('..'+sep) && !isAbsolute(r)));

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {const result=fn();db.exec('COMMIT');return result;}
  catch(error){db.exec('ROLLBACK');throw error;}
}

/**
 * Trusted fixture operator only. No client or network calls. Enrollment is only
 * for a fresh task path; there is no command to reopen a restore hold.
 */
export function restoreDeliveryGuard({controlPath, dbPath, operation, key, testRun, binding, evidence}={}) {
  if (testRun!==true) return denial('TEST_MODE_REQUIRED');
  let db;
  try {
    const control=pathFor(controlPath), ledger=pathFor(dbPath);
    if (pathsOverlap(dirname(control),dirname(ledger))) return denial('CONTROL_NOT_INDEPENDENT');
    if (operation==='enroll') {
      if (existsSync(ledger)) return denial('EXISTING_LEDGER_NOT_ENROLLABLE');
      // Exclusive creation: an old control DB can never be reset by enrollment.
      closeSync(openSync(control,'wx',0o600));
      db=new DatabaseSync(control);
      chmodSync(control,0o600);
      db.exec(`PRAGMA synchronous=FULL; CREATE TABLE restore_guard (
        id INTEGER PRIMARY KEY CHECK(id=1), path TEXT NOT NULL, held_at TEXT);
        CREATE TABLE restore_delivery_keys (task_key TEXT PRIMARY KEY,
        reserved_at TEXT NOT NULL, scenario INTEGER NOT NULL, notion TEXT NOT NULL, sheet_row INTEGER NOT NULL);`);
      db.prepare('INSERT INTO restore_guard(id,path) VALUES(1,?)').run(ledger);
      return {allowed:false,state:'Fixture Enrolled'};
    }
    if (!existsSync(control)) return denial('CONTROL_UNAVAILABLE');
    const readOnly=operation==='review'||operation==='status';
    db=new DatabaseSync(control,{readOnly});
    db.exec('PRAGMA busy_timeout=5000;'+(readOnly?'':'PRAGMA synchronous=FULL;'));
    const state=()=>db.prepare('SELECT path,held_at FROM restore_guard WHERE id=1').get();
    const own=state();
    if (!own || own.path!==ledger) return denial('LEDGER_NOT_ENROLLED');
    if (operation==='hold') {
      const heldAt=tx(db,()=>{
        db.prepare('UPDATE restore_guard SET held_at=COALESCE(held_at,?) WHERE id=1').run(new Date().toISOString());
        return state().held_at;
      });
      return {...denial('RESTORE_HOLD'),heldAt};
    }
    if (operation==='status') return own.held_at ? {...denial('RESTORE_HOLD'),heldAt:own.held_at} : {allowed:false,state:'Fixture Enrolled'};
    if (typeof key!=='string'||!validKey.test(key)) return denial('INVALID_KEY');
    if (operation==='review') {
      const original=db.prepare('SELECT * FROM restore_delivery_keys WHERE task_key=?').get(key);
      if (!own.held_at || !original) return denial('NO_INDEPENDENT_RESERVATION');
      const {historyComplete, runs, notionRows, sheetRows}=evidence??{};
      if (historyComplete!==true||![runs,notionRows,sheetRows].every(Array.isArray)) return denial('INCOMPLETE_PROVIDER_EVIDENCE');
      const matchingRuns=runs.filter(x=>x?.taskId===key || (x?.scenarioId===original.scenario &&
        (uuid(x?.notionId)===original.notion||x?.sheetRow===original.sheet_row)));
      const pages=notionRows.filter(x=>x?.taskId===key||uuid(x?.pageId)===original.notion);
      const rows=sheetRows.filter(x=>x?.taskId===key||x?.rowNumber===original.sheet_row);
      if (matchingRuns.length!==1||pages.length!==1||rows.length!==1) return denial('EVIDENCE_NOT_UNIQUE');
      const [run]=matchingRuns,[page]=pages,[row]=rows;
      if (run.taskId!==key||!Number.isFinite(Date.parse(run.executedAt))||Date.parse(run.executedAt)<Date.parse(original.reserved_at)||
        !execution(run.executionId)||run.status!=='success'||run.scenarioId!==original.scenario||
        run.sheetRow!==original.sheet_row||uuid(run.notionId)!==original.notion||
        page.taskId!==key||uuid(page.pageId)!==original.notion||page.executionId!==run.executionId||
        page.testRun!==true||page.status!=='Completed'||row.taskId!==key||row.rowNumber!==original.sheet_row||
        uuid(row.notionId)!==original.notion||row.testRun!==true) return denial('EVIDENCE_MISMATCH');
      // Correlation records no side effect and is deliberately not a release mechanism.
      return {allowed:false,state:'Correlated',executionId:run.executionId,heldAt:own.held_at};
    }
    if (operation!=='reserve') return denial('UNKNOWN_OPERATION');
    if (own.held_at) return {...denial('RESTORE_HOLD'),heldAt:own.held_at};
    const notion=uuid(binding?.notionId), scenario=binding?.scenarioId, row=binding?.sheetRow;
    if (!notion||!Number.isSafeInteger(scenario)||scenario<1||!Number.isSafeInteger(row)||row<2) return denial('EXACT_BINDING_REQUIRED');
    const access=operation=>localDelivery({dbPath:ledger,key,testRun:true,operation,binding:{notionId:notion,sheetRow:row}});
    // Match the existing route and local verification before burning the durable key.
    if (scenarioFor(key)!==scenario) return denial('ROUTE_MISMATCH');
    const local=access('inspect');
    if (local.delivery) return denial('LOCAL_DUPLICATE');
    const claim=tx(db,()=>{
      if (state().held_at) return 'RESTORE_HOLD';
      return db.prepare('INSERT INTO restore_delivery_keys VALUES (?,?,?,?,?) ON CONFLICT(task_key) DO NOTHING')
        .run(key,new Date().toISOString(),scenario,notion,row).changes===1 ? null : 'INDEPENDENT_DUPLICATE';
    });
    if (claim) return denial(claim);
    // A crash after the independent commit may burn a key; it cannot authorize a retry.
    return tx(db,()=>{
      if (state().held_at) return denial('RESTORE_HOLD');
      const local=access('reserve');
      return local.allowed ? {...local,state:'Fixture Reservation Only'} : denial('LOCAL_DUPLICATE');
    });
  } catch (error) {
    return denial(error.code==='LOCAL_VERIFICATION_REQUIRED' ? error.code : 'CONTROL_OR_LEDGER_UNAVAILABLE');
  } finally {db?.close();}
}
