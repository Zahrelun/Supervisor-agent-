// Test-only Make delivery outbox. Never retry dispatch after an ambiguous result.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, existsSync, lstatSync, openSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export const CONTROLLED_SCENARIO_ID = 7296210;
export const CANONICAL_INTAKE_TEST_ID = 7301455;
export const CANONICAL_INTAKE_TEST_KEY = 'DOTTY-T012-NOTION-INTAKE-001';
const scenarioFor = key => key === CANONICAL_INTAKE_TEST_KEY
  ? CANONICAL_INTAKE_TEST_ID : CONTROLLED_SCENARIO_ID;
const notionKey = /^[a-zA-Z0-9][a-zA-Z0-9:_.-]{0,119}$/;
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
function notionPageId(value) {
  if (typeof value !== 'string') return null;
  return uuid(value.replace(/^([a-f0-9]{8})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{12})$/i,
    '$1-$2-$3-$4-$5'));
}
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
    if (operation==='bind-sheet') {
      const exact=sheetBinding(binding);
      if (!exact || !sheetKey(key)) return denial('EXACT_SHEET_BINDING_REQUIRED');
      localDelivery({dbPath:ledger,key,testRun:true,operation:'inspect'});
      return tx(db,()=>{
        if (state().held_at) return denial('RESTORE_HOLD');
        db.exec(`CREATE TABLE IF NOT EXISTS restore_sheet_claims (
          task_key TEXT PRIMARY KEY, spreadsheet_id TEXT NOT NULL, tab_id INTEGER NOT NULL,
          cell_range TEXT NOT NULL, operation TEXT NOT NULL, used_at TEXT,
          UNIQUE(spreadsheet_id, tab_id, cell_range)
        )`);
        const result=db.prepare(`INSERT INTO restore_sheet_claims
          (task_key,spreadsheet_id,tab_id,cell_range,operation) VALUES (?,?,?,?,?)
          ON CONFLICT DO NOTHING`).run(key,exact.spreadsheetId,exact.tabId,exact.range,exact.operation);
        return result.changes===1 ? {allowed:false,state:'Sheet Fixture Bound'} : denial('SHEET_BINDING_EXISTS');
      });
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
    if (sheetKey(key)) return denial('SHEET_ONLY_ROUTE');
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

/**
 * Initiates a fixture journal write while holding the same SQLite interlock
 * used by restore holds and Make reservations. An already-started provider
 * request must be accounted for before restore.
 */
export async function dispatchNotionSnapshot({
  controlPath, dbPath, testRun, key, taskId, eventSeq, pageId, operation,
}, write) {
  if (testRun !== true) return denial('TEST_MODE_REQUIRED');
  if (!['create', 'update'].includes(operation) || typeof key !== 'string' || !notionKey.test(key) ||
      typeof taskId !== 'string' || !notionKey.test(taskId) || !Number.isSafeInteger(eventSeq) ||
      eventSeq < 1 || (operation === 'update' && !notionPageId(pageId))) return denial('INVALID_JOURNAL_BINDING');
  if (sheetKey(key)) return denial('SHEET_ONLY_ROUTE');
  const destination = operation === 'update' ? notionPageId(pageId) : null;
  let db;
  try {
    const control = pathFor(controlPath), ledger = pathFor(dbPath);
    if (pathsOverlap(dirname(control), dirname(ledger))) return denial('CONTROL_NOT_INDEPENDENT');
    if (!existsSync(control) || !existsSync(ledger)) return denial('CONTROL_OR_LEDGER_UNAVAILABLE');
    db = new DatabaseSync(control);
    db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
    const interlock = () => {
      const row = db.prepare('SELECT path,held_at FROM restore_guard WHERE id=1').get();
      if (row?.path !== ledger) return 'LEDGER_NOT_ENROLLED';
      return row.held_at ? 'RESTORE_HOLD' : null;
    };
    const claim = tx(db, () => {
      const blocked = interlock();
      if (blocked) return blocked;
      db.exec(`CREATE TABLE IF NOT EXISTS restore_notion_writes (
        task_key TEXT NOT NULL, operation TEXT NOT NULL, task_id TEXT NOT NULL,
        event_seq INTEGER NOT NULL, destination TEXT, acknowledged INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(task_key, operation)
      )`);
      const existing = db.prepare('SELECT * FROM restore_notion_writes WHERE task_key=?').all(key);
      if (existing.some(row => row.task_id !== taskId)) return 'JOURNAL_TASK_ID_MISMATCH';
      const creation = existing.find(row => row.operation === 'create');
      const previous = existing.find(row => row.operation === operation);
      if (operation === 'create' && existing.length) return 'PRIOR_JOURNAL_WRITE';
      if (creation && (eventSeq < creation.event_seq ||
          (creation.acknowledged && eventSeq === creation.event_seq) ||
          (creation.destination && destination !== creation.destination))) return 'JOURNAL_BINDING_MISMATCH';
      if (previous && (!previous.acknowledged || eventSeq <= previous.event_seq ||
          destination !== previous.destination)) return 'PRIOR_JOURNAL_WRITE';
      db.prepare(`INSERT INTO restore_notion_writes VALUES (?,?,?,?,?,0)
        ON CONFLICT(task_key,operation) DO UPDATE SET event_seq=excluded.event_seq, acknowledged=0`)
        .run(key, operation, taskId, eventSeq, destination);
      return null;
    });
    if (claim) return denial(claim);
    const attempt = tx(db, () => {
      const blocked = interlock();
      if (blocked) return { blocked };
      // Attach handlers before the transaction commits so a commit error cannot
      // leave a rejecting provider request unobserved.
      const result = Promise.resolve(write()).then(value => ({ value }), () => ({ failed: true }));
      return { result };
    });
    if (attempt.blocked) return denial(attempt.blocked);
    const { value, failed } = await attempt.result;
    if (failed) return denial('JOURNAL_WRITE_UNCONFIRMED');
    const confirmedPage = operation === 'create' ? notionPageId(value?.id) : destination;
    if (confirmedPage) {
      db.prepare(`UPDATE restore_notion_writes SET acknowledged=1,destination=?
        WHERE task_key=? AND operation=? AND event_seq=?`).run(confirmedPage, key, operation, eventSeq);
    }
    return { allowed: true, value };
  } catch {
    return denial('JOURNAL_WRITE_UNCONFIRMED');
  } finally {
    db?.close();
  }
}

const sheetKey = key => typeof key === 'string' && /^SHEETS-FIXTURE-[A-Za-z0-9_-]{1,60}$/.test(key);
function sheetBinding(binding) {
  const { spreadsheetId, tabId, range, operation } = binding ?? {};
  if (typeof spreadsheetId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(spreadsheetId) ||
      !Number.isSafeInteger(tabId) || tabId < 0 || range !== "'Controlled Acceptance'!A2:H2" ||
      operation !== 'update_raw') return null;
  return { spreadsheetId, tabId, range, operation };
}

// The trusted provider adapter receives the bound destination inside the gate.
// A callback is never started by enrollment or by a standalone reservation.
export async function dispatchSheetFixture({ controlPath, dbPath, testRun, key, binding }, write) {
  if (testRun !== true) return denial('TEST_MODE_REQUIRED');
  const exact=sheetBinding(binding);
  if (!exact || !sheetKey(key) || typeof write !== 'function') return denial('EXACT_SHEET_BINDING_REQUIRED');
  let db;
  try {
    const control=pathFor(controlPath), ledger=pathFor(dbPath);
    if (pathsOverlap(dirname(control),dirname(ledger))) return denial('CONTROL_NOT_INDEPENDENT');
    if (!existsSync(control) || !existsSync(ledger)) return denial('CONTROL_OR_LEDGER_UNAVAILABLE');
    db=new DatabaseSync(control);
    db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
    const interlock=()=>{
      const row=db.prepare('SELECT path,held_at FROM restore_guard WHERE id=1').get();
      if (row?.path!==ledger) return 'LEDGER_NOT_ENROLLED';
      return row.held_at ? 'RESTORE_HOLD' : null;
    };
    const claim=tx(db,()=>{
      const blocked=interlock();
      if (blocked) return blocked;
      localDelivery({dbPath:ledger,key,testRun:true,operation:'inspect'});
      const result=db.prepare(`UPDATE restore_sheet_claims SET used_at=?
        WHERE task_key=? AND spreadsheet_id=? AND tab_id=? AND cell_range=?
        AND operation=? AND used_at IS NULL`).run(new Date().toISOString(),key,
        exact.spreadsheetId,exact.tabId,exact.range,exact.operation);
      return result.changes===1 ? null : 'SHEET_BINDING_UNAVAILABLE';
    });
    if (claim) return denial(claim);
    const attempt=tx(db,()=>{
      const blocked=interlock();
      if (blocked) return {blocked};
      const result=Promise.resolve(write(Object.freeze(exact))).then(value=>({value}),()=>({failed:true}));
      return {result};
    });
    if (attempt.blocked) return denial(attempt.blocked);
    const {value,failed}=await attempt.result;
    return failed ? denial('SHEET_WRITE_UNCONFIRMED') : {allowed:true,state:'Readback Required',value};
  } catch (error) {
    return denial(error?.code==='LOCAL_VERIFICATION_REQUIRED' ? error.code : 'SHEET_WRITE_UNCONFIRMED');
  } finally {db?.close();}
}
