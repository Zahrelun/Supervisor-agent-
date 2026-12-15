import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { backup, DatabaseSync } from 'node:sqlite';
import { controlledDelivery, dispatchSheetFixture, CONTROLLED_SCENARIO_ID } from '../src/tasks/controlledDelivery.js';
import { runControlledAssignment } from '../src/tasks/controlledAssignment.js';
import { restoreDeliveryGuard } from '../src/tasks/restoreDeliveryGuard.js';

import { writeNotionTaskSnapshot } from '../src/execution/notionJournal.js';

const key='RESTORE-GUARD-TEST-001';
const notionId='98765555-1000-4678-aaaa-123456789abc';
const executionId='c123456789ab4cdeafa9876543214321';
const binding={notionId,scenarioId:CONTROLLED_SCENARIO_ID,sheetRow:11};
const moduleUrl=new URL('../src/tasks/restoreDeliveryGuard.js',import.meta.url).href;
const cliPath=fileURLToPath(new URL('../scripts/run-controlled-assignment.mjs',import.meta.url));
const cli=data=>JSON.parse(execFileSync(process.execPath,[cliPath,JSON.stringify(data)],{encoding:'utf8'}));
const subprocess=(data)=>JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',
  `import {restoreDeliveryGuard as guard} from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify(guard(JSON.parse(process.argv[1]))));`,
  JSON.stringify(data)],{encoding:'utf8'}));

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'supervisor-restore-guard-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  for(const name of ['independent','ledger','snapshots']) mkdirSync(join(dir,name));
  const dbPath=join(dir,'ledger','task.sqlite'), controlPath=join(dir,'independent','guard.sqlite');
  const common={dbPath,controlPath,key,testRun:true,binding};
  return {dir,dbPath,controlPath,common,call:(operation,extra={})=>restoreDeliveryGuard({...common,...extra,operation})};
}
const snapshot=async (given,dest)=>{
  const db=new DatabaseSync(given,{readOnly:true});
  try {await backup(db,dest);} finally {db.close();}
  const check=new DatabaseSync(dest,{readOnly:true});
  try {assert.equal(Object.values(check.prepare('PRAGMA integrity_check').get())[0],'ok');}
  finally {check.close();}
};
function evidence() {
  return {historyComplete:true,runs:[{taskId:key,...binding,executionId,executedAt:new Date().toISOString(),status:'success'}],
    notionRows:[{taskId:key,pageId:notionId,executionId,testRun:true,status:'Completed'}],
    sheetRows:[{taskId:key,notionId,rowNumber:11,testRun:true}]};
}

test('independent claim blocks duplicate even if a stale ledger has no reservation',async t=>{
  const f=fixture(t);
  assert.equal(f.call('enroll').state,'Fixture Enrolled');
  assert.equal((await runControlledAssignment({...f.common,mode:'success'})).task.status,'Completed');
  const old=join(f.dir,'snapshots','old.sqlite');
  await snapshot(f.dbPath,old);
  assert.equal(cli({...f.common,operation:'reserve'}).allowed,true);
  rmSync(f.dbPath);await snapshot(old,f.dbPath);
  const denied=cli({...f.common,operation:'reserve'});
  assert.equal(denied.reason,'INDEPENDENT_DUPLICATE');
  assert.equal(denied.allowed,false);
});

test('hold survives two stale restores and fresh processes; even exact review cannot authorize dispatch',async t=>{
  const f=fixture(t);
  assert.equal(f.call('enroll').state,'Fixture Enrolled');
  await runControlledAssignment({...f.common,mode:'success'});
  const fresh='RESTORE-UNSPENT-001';
  await runControlledAssignment({...f.common,key:fresh,mode:'success'});
  controlledDelivery({...f.common,operation:'inspect'});
  const old=join(f.dir,'snapshots','old.sqlite');
  await snapshot(f.dbPath,old);
  assert.equal(f.call('reserve').allowed,true);
  const proof=evidence(), heldAt=f.call('hold').heldAt;
  assert.ok(heldAt);
  for(let i=0;i<2;i++){
    rmSync(f.dbPath);await snapshot(old,f.dbPath);
    assert.deepEqual(cli({...f.common,operation:'reserve'}),
      {allowed:false,state:'Needs Manual Review',reason:'RESTORE_HOLD',heldAt});
    assert.equal(cli({...f.common,key:fresh,operation:'reserve'}).reason,'RESTORE_HOLD');
    assert.equal(controlledDelivery({...f.common,key:fresh,operation:'reserve'}).reason,'RESTORE_HOLD');
    const missing=f.call('review');assert.equal(missing.reason,'INCOMPLETE_PROVIDER_EVIDENCE');
    assert.equal(f.call('review',{evidence:{...proof,historyComplete:false}}).reason,'INCOMPLETE_PROVIDER_EVIDENCE');
    assert.equal(f.call('review',{evidence:{...proof,notionRows:[]}}).reason,'EVIDENCE_NOT_UNIQUE');
    assert.equal(f.call('review',{evidence:{...proof,runs:[proof.runs[0],proof.runs[0]]}}).reason,'EVIDENCE_NOT_UNIQUE');
    assert.equal(f.call('review',{evidence:{...proof,runs:[proof.runs[0],{...proof.runs[0],taskId:'wrong-key'}]}}).reason,'EVIDENCE_NOT_UNIQUE');
    assert.equal(f.call('review',{evidence:{...proof,sheetRows:[{...proof.sheetRows[0],rowNumber:12}]}}).reason,'EVIDENCE_MISMATCH');
    assert.equal(f.call('review',{evidence:{...proof,runs:[{...proof.runs[0],executionId:'b123456789ab4cdeafa9876543214321'}]}}).reason,'EVIDENCE_MISMATCH');
    assert.deepEqual(f.call('review',{evidence:proof}),{allowed:false,state:'Correlated',executionId,heldAt});
    assert.equal(f.call('hold').heldAt,heldAt);
    assert.equal(f.call('enroll').allowed,false);
    assert.equal(f.call('unlock',{evidence:proof}).allowed,false);
    assert.equal(subprocess({...f.common,operation:'status'}).heldAt,heldAt);
    const read=new DatabaseSync(f.dbPath,{readOnly:true});
    try {assert.equal(read.prepare('SELECT COUNT(*) AS count FROM controlled_deliveries').get().count,0);}
    finally {read.close();}
  }
});

test('missing, corrupt, wrong-path or colocated control cannot permit reservation',async t=>{
  const f=fixture(t);
  assert.equal(f.call('reserve').reason,'CONTROL_UNAVAILABLE');
  assert.equal(f.call('reserve',{testRun:false}).reason,'TEST_MODE_REQUIRED');
  assert.equal(f.call('enroll').state,'Fixture Enrolled');
  assert.equal(f.call('reserve',{dbPath:join(f.dir,'snapshots','copy.sqlite')}).reason,'LEDGER_NOT_ENROLLED');
  assert.equal(f.call('reserve',{controlPath:join(f.dir,'ledger','bad.sqlite')}).reason,'CONTROL_NOT_INDEPENDENT');
  await runControlledAssignment({...f.common,mode:'success'});
  assert.equal(f.call('enroll',{controlPath:join(f.dir,'independent','new.sqlite')}).reason,'EXISTING_LEDGER_NOT_ENROLLABLE');
  assert.equal(f.call('reserve',{binding:{...binding,scenarioId:10}}).reason,'ROUTE_MISMATCH');
  writeFileSync(f.controlPath,'not a control database');
  assert.equal(f.call('reserve').reason,'CONTROL_OR_LEDGER_UNAVAILABLE');
});

test('legacy CLI reserve input no longer works and concurrent guarded requests get at most one reservation',async t=>{
  const f=fixture(t);
  assert.equal(f.call('enroll').state,'Fixture Enrolled');
  await runControlledAssignment({...f.common,mode:'success'});
  assert.equal(cli({dbPath:f.dbPath,key,testRun:true,operation:'reserve'}).allowed,false);
  assert.equal(cli({...f.common,binding:undefined,operation:'reserve'}).reason,'EXACT_BINDING_REQUIRED');
  const attempt=async()=>JSON.parse((await promisify(execFile)(process.execPath,
    [cliPath,JSON.stringify({...f.common,operation:'reserve'})],{encoding:'utf8'})).stdout);
  const results=await Promise.all([attempt(),attempt(),attempt(),attempt()]);
  assert.equal(results.filter(r=>r.allowed===true).length,1);
  assert.ok(results.filter(r=>!r.allowed).every(r=>['INDEPENDENT_DUPLICATE','LOCAL_DUPLICATE'].includes(r.reason)));
  const {delivery}=cli({...f.common,operation:'inspect'});
  assert.equal(delivery.notion_id,notionId);
  assert.equal(delivery.sheet_row,binding.sheetRow);
});

test('a failed local outbox write leaves the independent reservation consumed',async t=>{
  const f=fixture(t);
  assert.equal(f.call('enroll').state,'Fixture Enrolled');
  await runControlledAssignment({...f.common,mode:'success'});
  assert.equal(cli({...f.common,operation:'inspect'}).delivery,null);
  const db=new DatabaseSync(f.dbPath);
  try {
    db.exec(`CREATE TRIGGER fixture_abort_reserve BEFORE INSERT ON controlled_deliveries
      BEGIN SELECT RAISE(ABORT,'offline fixture outbox write failure'); END;`);
  } finally { db.close(); }

  const result=cli({...f.common,operation:'reserve'});
  assert.equal(result.allowed,false);
  assert.equal(result.reason,'CONTROL_OR_LEDGER_UNAVAILABLE');
  assert.equal(cli({...f.common,operation:'inspect'}).delivery,null);
  const control=new DatabaseSync(f.controlPath,{readOnly:true});
  try {
    const spent=control.prepare('SELECT task_key,scenario,notion,sheet_row FROM restore_delivery_keys WHERE task_key=?').get(key);
    assert.deepEqual({...spent},{task_key:key,scenario:binding.scenarioId,notion:notionId,sheet_row:binding.sheetRow});
  } finally { control.close(); }

  const recovered=new DatabaseSync(f.dbPath);
  try { recovered.exec('DROP TRIGGER fixture_abort_reserve'); }
  finally { recovered.close(); }
  const retry=cli({...f.common,operation:'reserve'});
  assert.equal(retry.allowed,false);
  assert.equal(retry.reason,'INDEPENDENT_DUPLICATE');
  assert.equal(cli({...f.common,operation:'inspect'}).delivery,null);

  const unrelated={...f.common,key:'RESTORE-OTHER-WRITE-001',
    binding:{...binding,notionId:'98765555-1000-4678-aaaa-123456789abd',sheetRow:12}};
  await runControlledAssignment({...unrelated,mode:'success'});
  assert.equal(cli({...unrelated,operation:'reserve'}).allowed,true);
});

test('one persisted hold blocks both Make reservation and Notion dispatch on a restored ledger', async (t) => {
  const f=fixture(t);
  assert.equal(f.call('enroll').state,'Fixture Enrolled');
  await runControlledAssignment({...f.common,mode:'success'});
  const old=join(f.dir,'snapshots','shared.sqlite');
  await snapshot(f.dbPath,old);
  const hold=f.call('hold');
  assert.equal(hold.reason,'RESTORE_HOLD');
  rmSync(f.dbPath);
  await snapshot(old,f.dbPath);

  const make=cli({...f.common,operation:'reserve'});
  assert.equal(make.reason,'RESTORE_HOLD');
  assert.equal(make.heldAt,hold.heldAt);

  const taskId='same-ledger-notion-fixture';
  const journal=await writeNotionTaskSnapshot({
    taskId, idempotencyKey:'notion-restore-check', type:'lead', status:'Completed', attempts:1, testRun:true,
  }, {
    findByTaskId:async()=>({complete:true,pages:[{id:notionId,taskId}]}),
    updatePage:async()=>assert.fail('Notion provider invoked after restore hold'),
  }, {dbPath:f.dbPath,controlPath:f.controlPath,eventSeq:1});
  assert.deepEqual(journal,{state:'needs_manual_review',reason:'RESTORE_HOLD'});
});

test('Sheets dispatch consumes one exact fixture binding and rejects alternate routes', async (t) => {
  const f=fixture(t);
  const key='SHEETS-FIXTURE-exact-route';
  const binding={spreadsheetId:'synthetic-spreadsheet-id',tabId:101,
    range:"'Controlled Acceptance'!A2:H2",operation:'update_raw'};
  const args={...f.common,key,binding};
  assert.equal(f.call('enroll').state,'Fixture Enrolled');
  await runControlledAssignment({...args,mode:'success'});
  const unexpected=()=>assert.fail('unexpected Sheets dispatch');
  assert.equal((await dispatchSheetFixture(args,unexpected)).allowed,false);
  assert.equal(f.call('bind-sheet',{key,binding}).state,'Sheet Fixture Bound');
  assert.equal(cli({...f.common,key,operation:'reserve'}).reason,'SHEET_ONLY_ROUTE');

  for (const change of [{spreadsheetId:'wrong-spreadsheet-id'},{tabId:102},
    {range:"'Controlled Acceptance'!A3:H3"},{operation:'append'}]) {
    assert.equal((await dispatchSheetFixture({...args,binding:{...binding,...change}},unexpected)).allowed,false);
  }
  let calls=0;
  const result=await dispatchSheetFixture(args,async exact=>{
    assert.deepEqual(exact,binding);
    assert.ok(Object.isFrozen(exact));
    calls++;
    throw new Error('receipt lost');
  });
  assert.equal(result.reason,'SHEET_WRITE_UNCONFIRMED');
  assert.equal((await dispatchSheetFixture(args,unexpected)).reason,'SHEET_BINDING_UNAVAILABLE');
  assert.equal(calls,1);
});

test('a restored ledger cannot dispatch an authorized but unused Sheets binding on hold', async (t) => {
  const f=fixture(t);
  const key='SHEETS-FIXTURE-held-route';
  const binding={spreadsheetId:'synthetic-spreadsheet-id',tabId:101,
    range:"'Controlled Acceptance'!A2:H2",operation:'update_raw'};
  const args={...f.common,key,binding};
  assert.equal(f.call('enroll').state,'Fixture Enrolled');
  await runControlledAssignment({...args,mode:'success'});
  assert.equal(f.call('bind-sheet',{key,binding}).state,'Sheet Fixture Bound');
  const old=join(f.dir,'snapshots','sheets.sqlite');
  await snapshot(f.dbPath,old);
  assert.equal(f.call('hold').reason,'RESTORE_HOLD');
  rmSync(f.dbPath);
  await snapshot(old,f.dbPath);
  assert.equal((await dispatchSheetFixture(args,()=>assert.fail('write after hold'))).reason,'RESTORE_HOLD');
});
