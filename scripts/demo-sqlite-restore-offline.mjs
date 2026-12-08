/** Offline acceptance rehearsal. No network/connector code, live ledgers, or provider dispatch. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { backup, DatabaseSync } from 'node:sqlite';

const repo = resolve(process.argv[2] ?? '.');
const expected = 'e4cae2a2125ce6cb67b28e43f34a1661d43d5fac';
const git = (...args) => execFileSync('git', ['-C', repo, ...args], {encoding:'utf8'}).trim();
assert.equal(git('rev-parse', 'HEAD'), expected);
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');
const mod = path => import(pathToFileURL(join(repo,path)).href);
const { controlledDelivery, CONTROLLED_SCENARIO_ID } = await mod('src/tasks/controlledDelivery.js');
const { runControlledAssignment } = await mod('src/tasks/controlledAssignment.js');
const { reconcileControlledDelivery } = await mod('src/tasks/reconcileControlledDelivery.js');
process.umask(0o077);
const dir = mkdtempSync(join(tmpdir(),'dotty-fixture-restore-'));
const live = join(dir,'fixture-source.sqlite');
const saved = join(dir,'snapshot.sqlite');
const restored = join(dir,'restored.sqlite');
const diagnostic = join(dir,'diagnostic.sqlite');
const providerFile = join(dir,'independent-mock-provider.json');
const queueCli = join(repo,'scripts/run-persistent-queue.mjs');
const now = () => new Date().toISOString();
const startedAt = now();
const cli = (action,db,input) => JSON.parse(execFileSync(process.execPath,[queueCli,action,db,...(input===undefined?[]:[JSON.stringify(input)])], {encoding:'utf8'}));
const make = (dbPath,key,operation,evidence) => controlledDelivery({dbPath,key,operation,evidence,testRun:true});
const completed = {testRun:true,type:'lead',idempotencyKey:'RESTORE-COMPLETED-001',input:{fields:{message:'Synthetic LIHEAP case, denied over documentation'}}};
const queued = {testRun:true,type:'renewal_check',idempotencyKey:'RESTORE-QUEUED-001',input:{}};
const external = {testRun:true,type:'lead',idempotencyKey:'RESTORE-POST-SNAPSHOT-001',input:{fields:{message:'Synthetic LIHEAP case, missing application documents'}}};
const record = (name, fn) => { const result=fn(); return {name,...result}; };
const snapshot = async (from,to) => {
  const db=new DatabaseSync(from,{readOnly:true});
  try { await backup(db,to); chmodSync(to,0o600); }
  finally { db.close(); }
  const verify=new DatabaseSync(to,{readOnly:true});
  try {
    assert.deepEqual(verify.prepare('PRAGMA integrity_check').all().map(Object.values),[['ok']]);
    assert.deepEqual(verify.prepare('PRAGMA foreign_key_check').all(),[]);
  } finally { verify.close(); }
};
const seed = input => {
  const [r]=cli('enqueue',live,[input]); assert.equal(r.duplicate,false); return r.task;
};
const c=seed(completed);
const [c0]=cli('work',live,{limit:5,waitMs:0});
assert.equal(c0.task.taskId,c.taskId); assert.equal(c0.task.status,'Completed');
const x=seed(external);
const [x0]=cli('work',live,{limit:5,waitMs:0});
assert.equal(x0.task.taskId,x.taskId); assert.equal(x0.task.status,'Completed');
const y=seed(queued);
assert.equal(y.status,'Received');
assert.equal((await runControlledAssignment({dbPath:live,key:external.idempotencyKey,testRun:true})).task.status,'Completed');
assert.equal(make(live,external.idempotencyKey,'inspect').delivery,null);
await snapshot(live,saved);
const backupCompleteAt=now();
await new Promise(r=>setTimeout(r,20));
const key=external.idempotencyKey;
const {allowed,delivery}=make(live,key,'reserve');
assert.equal(allowed,true);
const notionId='f1000000-0000-4000-8000-000000000001';
const executionId='f2000000000040008000000000000002';
let fixtureProviderActions=0;
function fakeProviderWrite() {
  assert.equal(fixtureProviderActions++,0);
  const evidence={scenarioId:CONTROLLED_SCENARIO_ID,taskId:key,notionId,executionId,executedAt:now(),sheetRow:9,status:'success'};
  assert.ok(Date.parse(evidence.executedAt)>Date.parse(backupCompleteAt));
  writeFileSync(providerFile,JSON.stringify({historyComplete:true,notionRows:[{taskId:key,pageId:notionId,testRun:true,status:'Completed',executionId}],runs:[evidence],sheetRows:[{rowNumber:9,title:'TEST ONLY - Supervisor integration',note:`Not a job listing. Task ${key}; Notion ${notionId}`}]}),{flag:'wx',mode:0o600});
  return evidence;
}
const evidence=fakeProviderWrite();
make(live,key,'receipt',evidence);
assert.equal(make(live,key,'verify',evidence).delivery.state,'Verified');
await snapshot(saved,restored);
await snapshot(saved,diagnostic);
const restoredAt=now();
const cases=[];
cases.push(record('Completed before backup',()=>{
  const [again]=cli('enqueue',restored,[completed]);
  assert.equal(again.duplicate,true); assert.equal(again.task.taskId,c.taskId);
  assert.equal(again.task.status,'Completed'); assert.equal(again.task.attempts,1);
  return {id:c.taskId,key:completed.idempotencyKey,result:'duplicate, original ID, one lifetime attempt'};
}));
cases.push(record('Queued at backup',()=>{
  const [done]=cli('work',restored,{limit:5,waitMs:0});
  assert.equal(done.task.taskId,y.taskId); assert.equal(done.task.status,'Completed');
  assert.equal(done.task.attempts,1); assert.equal(done.task.verification.length,3);
  assert.ok(done.task.verification.every(a=>a.passed));
  const [again]=cli('enqueue',restored,[queued]);
  assert.equal(again.duplicate,true); assert.equal(again.task.taskId,y.taskId);
  assert.deepEqual(cli('work',restored,{limit:5,waitMs:0}),[]);
  return {id:y.taskId,key:queued.idempotencyKey,result:'one job executed, three verified checks, no second work',startedAt:done.task.startedAt,finishedAt:done.task.finishedAt};
}));
cases.push(record('Provider receipt after backup',()=>{
  const [again]=cli('enqueue',restored,[external]);
  assert.equal(again.duplicate,true); assert.equal(again.task.taskId,x.taskId);
  const p=JSON.parse(readFileSync(providerFile,'utf8'));
  const missing=make(restored,key,'inspect').delivery;
  assert.equal(missing,null);
  assert.deepEqual(reconcileControlledDelivery({key,delivery:missing,...p}),{state:'Needs Manual Review',reason:'NO_PENDING_RESERVATION'});
  assert.equal(reconcileControlledDelivery({key,delivery,...p}).state,'Correlated');
  assert.equal(reconcileControlledDelivery({key,delivery,...p,historyComplete:false}).state,'Needs Manual Review');
  assert.equal(reconcileControlledDelivery({key,delivery,...p,sheetRows:[]}).state,'Needs Manual Review');
  // Existing reserve alone has no sense of backup age. Prove it only on the
  // disconnected diagnostic copy. Never invoke a provider from that reservation.
  assert.equal(make(diagnostic,key,'reserve').allowed,true);
  // The actual restored copy remains fenced: no reserve and no send under the runbook.
  assert.equal(make(restored,key,'inspect').delivery,null);
  return {id:x.taskId,key,outcome:'Needs Manual Review',reason:'NO_PENDING_RESERVATION',diagnosticWouldReserve:true,fixtureExecutionId:executionId,fixtureExecutedAt:evidence.executedAt};
}));
assert.deepEqual(cli('work',restored,{limit:5,waitMs:0}),[]);
assert.equal(fixtureProviderActions,1);
console.log(JSON.stringify({revision:expected,node:process.version,platform:process.platform,startedAt,backupCompleteAt,restoredAt,finishedAt:now(),integrity:'ok on snapshot, restore and diagnostic',cases,providerActionsAfterRestore:0,actualExternalCalls:0},null,2));
