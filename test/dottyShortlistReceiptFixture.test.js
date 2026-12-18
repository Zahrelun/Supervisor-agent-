import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ExecutionQueue } from '../src/execution/queue.js';

// Offline contract rehearsal: separate ledgers for dispatch and a fake provider.
// No real spreadsheet adapter, tokens, connectors, or automatic retry.
const boundRow = 2;
const expected = JSON.stringify(['fictional-review-only', 'fixture-notice:fixture-product', 4]);
const compareAndResolve = (ledger, rows) => {
  const wanted = ledger.prepare('SELECT * FROM intent WHERE id=1').get();
  if (!wanted || wanted.state !== 'pending') return 'no_pending_intent';
  const row = rows?.length === 1 ? rows[0] : undefined;
  if (row?.slot !== wanted.slot || row?.cells !== wanted.cells) return 'manual_review';
  ledger.prepare("UPDATE intent SET state='verified' WHERE id=1 AND state='pending'").run();
  return 'verified';
};

function rehearsal(fault, verify) {
  const dir = mkdtempSync(join(tmpdir(),'shortlist-receipt-'));
  const ledgerFile = join(dir,'local.sqlite');
  const providerFile = join(dir,'mock.sqlite');
  let ledger, remote;
  try {
    ledger = new DatabaseSync(ledgerFile);
    remote = new DatabaseSync(providerFile);
    ledger.exec('CREATE TABLE intent (id INTEGER PRIMARY KEY, slot INTEGER, cells TEXT, state TEXT)');
    remote.exec('CREATE TABLE projection (slot INTEGER PRIMARY KEY, cells TEXT); CREATE TABLE attempts (n INTEGER);');
    const dispatch = () => {
      const claimed = ledger.prepare("INSERT OR IGNORE INTO intent VALUES (1,?,?,'pending')").run(boundRow,expected);
      if (claimed.changes !== 1) return 'blocked';
      remote.exec('INSERT INTO attempts VALUES(1)');
      if (fault === 'written') remote.prepare('INSERT INTO projection VALUES (?,?)').run(boundRow,expected);
      if (fault === 'wrong') remote.prepare('INSERT INTO projection VALUES (?,?)').run(boundRow,expected.replace(',4]',',3]'));
      if (fault === 'wrong_slot') remote.prepare('INSERT INTO projection VALUES (?,?)').run(boundRow+1,expected);
      if (fault === 'duplicate') {
        const insert = remote.prepare('INSERT INTO projection VALUES (?,?)');
        insert.run(boundRow,expected);
        insert.run(boundRow+1,expected);
      }
      return 'receipt_lost';
    };
    assert.equal(dispatch(),'receipt_lost');
    ledger.close();
    remote.close();
    ledger = new DatabaseSync(ledgerFile);
    remote = new DatabaseSync(providerFile);
    assert.equal(dispatch(),'blocked');
    const rows = remote.prepare('SELECT * FROM projection ORDER BY slot').all();
    assert.equal(compareAndResolve(ledger,rows),verify?'verified':'manual_review');
    assert.equal(ledger.prepare('SELECT state FROM intent WHERE id=1').get().state,verify?'verified':'pending');
    assert.equal(dispatch(),'blocked');
    assert.equal(remote.prepare('SELECT COUNT(*) AS n FROM attempts').get().n,1);
    assert.deepEqual(remote.prepare('SELECT * FROM projection ORDER BY slot').all(),rows);
  } finally {
    ledger?.close();
    remote?.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
}
for (const [name, fault, verified] of [
  ['exact bound-row readback verifies after a lost response','written',true],
  ['missing row holds without another write','missing',false],
  ['stale revision holds without another write','wrong',false],
  ['matching content in another row does not verify','wrong_slot',false],
  ['two copies do not verify','duplicate',false],
]) test(name,()=>rehearsal(fault,verified));

test('a retry becoming due between claim and wait is still processed in the same run', async () => {
  const dir = mkdtempSync(join(tmpdir(),'queue-retry-boundary-'));
  let now=10000, attempts=0;
  const q=new ExecutionQueue({dbPath:join(dir,'queue.sqlite'),now:()=>now,retryBaseMs:2,
    routes:{lead:{worker:'Lead Classifier',sideEffectFree:true,execute:async ({taskId,type})=>{
      const base={taskId,assignmentType:type,worker:'Lead Classifier',sources:[]};
      if (++attempts===1) return {...base,status:'failed',errors:[{code:'ETIMEDOUT',message:'synthetic timeout'}]};
      return {...base,status:'completed',verification:[{check:'fixture',passed:true}],result:{ok:true}};
    }}}});
  try {
    const {task}=q.enqueue({type:'lead',input:{},testRun:true,idempotencyKey:'retry-boundary-fixture'});
    const next=q.runNext.bind(q);
    q.runNext=async ()=>{
      const result=await next();
      if (!result && attempts===1) now=10002; // exactly ready_at, after the empty claim
      return result;
    };
    await q.work({waitMs:200});
    assert.equal(q.get(task.taskId).attempts,2);
    assert.equal(q.get(task.taskId).status,'Completed');
  } finally { q.close(); rmSync(dir,{recursive:true,force:true,maxRetries:3}); }
});
