// Offline/test-only gate around the existing controlled delivery reservation.
// The independent control database must not travel with task-ledger backups.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, existsSync, lstatSync, openSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { controlledDelivery } from './controlledDelivery.js';

const keyFormat = /^[A-Za-z0-9:_-]{1,100}$/;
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
    if (typeof key!=='string'||!keyFormat.test(key)) return denial('INVALID_KEY');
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
    const access=operation=>controlledDelivery({dbPath:ledger,key,testRun:true,operation});
    // Match the existing route and local verification before burning the durable key.
    if (access('inspect').scenarioId!==scenario) return denial('ROUTE_MISMATCH');
    const claim=tx(db,()=>{
      if (state().held_at) return 'RESTORE_HOLD';
      return db.prepare('INSERT INTO restore_delivery_keys VALUES (?,?,?,?,?) ON CONFLICT(task_key) DO NOTHING')
        .run(key,new Date().toISOString(),scenario,notion,row).changes===1 ? null : 'INDEPENDENT_DUPLICATE';
    });
    if (claim) return denial(claim);
    // A crash after the independent commit may burn a key; it cannot authorize a retry.
    return tx(db,()=>{
      if (state().held_at) return denial('RESTORE_HOLD');
      return access('reserve').allowed ? {allowed:true,state:'Fixture Reservation Only'} : denial('LOCAL_DUPLICATE');
    });
  } catch {
    return denial('CONTROL_OR_LEDGER_UNAVAILABLE');
  } finally {db?.close();}
}
