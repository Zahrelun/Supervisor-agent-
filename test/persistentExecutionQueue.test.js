import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { ExecutionQueue } from '../src/execution/queue.js';
import { restoreDeliveryGuard } from '../src/tasks/controlledDelivery.js';
import { testRoutes } from '../src/execution/testRoutes.js';

const run=promisify(execFile);
function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'dotty-queue-'));
  const queues = new Set();
  const dbPath = join(dir, 'queue.sqlite');
  t.after(() => {
    for (const queue of queues) queue.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return {
    dbPath,
    open(options = {}) {
      const queue = new ExecutionQueue({ ...options, dbPath });
      queues.add(queue);
      return queue;
    },
    close(queue) {
      queue.close();
      queues.delete(queue);
    },
  };
}
const item=(key,type='lead',input={})=>({type,input,testRun:true,idempotencyKey:key});
const answer=(c,w='Lead Classifier')=>({taskId:c.taskId,assignmentType:c.type,worker:w,
  status:'completed',verification:[{check:'safe fixture',passed:true}],sources:[],result:{ok:true}});
const route=(execute=async c=>answer(c), sideEffectFree=true, worker='Lead Classifier')=>({worker,execute,sideEffectFree});
async function cli(dbPath,action,arg) {
  const args=['scripts/run-persistent-queue.mjs',action,dbPath];
  if(arg!==undefined) args.push(JSON.stringify(arg));
  const command = run(process.execPath, args, { timeout: 30000, windowsHide: true });
  const [result] = await Promise.allSettled([
    command,
    new Promise((resolve) => command.child.once('close', resolve)),
  ]);
  if (result.status === 'rejected') throw result.reason;
  return JSON.parse(result.value.stdout);
}
// Wait for both child processes to close even when one fails.
async function concurrent(...commands) {
  const results = await Promise.allSettled(commands);
  const errors = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
  if (errors.length) throw new AggregateError(errors, 'Concurrent queue command failed');
  return results.map((result) => result.value);
}

test('a single worker process advances multiple queued assignments; restart preserves results and is a no-op',async t=>{
  const {dbPath:path}=setup(t);
  const jobs=[item('test-lead','lead',{id:'synthetic',source:'form',fields:{message:'I got denied for LIHEAP and the documentation is confusing.'},receivedAt:'2026-12-04T00:00:00Z'}),
    item('test-renewal','renewal_check',{now:'2026-12-04T00:00:00Z'}),
    item('test-content','content_request',{problem:'Synthetic fixture',pillar:'Test',verified:true,sources:[{url:'https://example.com/fixture'}],formats:['tiktok_caption']})];
  const enq=await cli(path,'enqueue',jobs);
  const results=await cli(path,'work',{limit:10});
  assert.deepEqual(results.map(x=>x.task.taskId),enq.map(x=>x.task.taskId));
  assert.deepEqual(results.map(x=>x.task.worker),['Lead Classifier','Renewal','Content']);
  assert.ok(results.every(x=>x.task.status==='Completed'&&x.task.attempts===1&&x.task.verification.length>0));
  assert.deepEqual(await cli(path,'work',{limit:10}),[]);
  for(const {task} of results) {
    assert.deepEqual((await cli(path,'events',{taskId:task.taskId})).map(x=>x.status),['Received','Routed','In Progress','Verified','Completed']);
  }
});
test('simultaneous OS processes share an atomic task claim and one stable task ID',async t=>{
  const {dbPath:p}=setup(t);
  const jobs=[item('same','renewal_check',{now:'2026-12-04T00:00:00Z'})];
  await cli(p,'list');
  const both=await concurrent(cli(p,'enqueue',jobs),cli(p,'enqueue',jobs));
  assert.equal(both[0][0].task.taskId,both[1][0].task.taskId);
  assert.equal(both.flat().filter(v=>!v.duplicate).length,1);
  const runs=await concurrent(cli(p,'work',{limit:1}),cli(p,'work',{limit:1}));
  assert.equal(runs.flat().length,1);
  assert.equal(runs.flat()[0].task.attempts,1);
});
test('conflicting idempotency key, non-test flags and unapproved routes fail closed',t=>{
  const q=setup(t).open({routes:testRoutes()});
  const a=q.enqueue(item('stable','lead',{a:1,b:2}));
  assert.equal(q.enqueue(item('stable','lead',{b:2,a:1})).task.taskId,a.task.taskId);
  assert.throws(()=>q.enqueue(item('stable','lead',{a:4,b:2})),/different assignment/);
  assert.throws(()=>q.enqueue({...item('test-only'),testRun:false}),/Unapproved/);
  assert.throws(()=>q.enqueue(item('payment','payment')),/Unapproved/);
});
test('expired pure work is reclaimed, and an old process cannot overwrite its result',async t=>{
  const fixture=setup(t);let current=10000;
  const conf={routes:{lead:route()},now:()=>current,leaseMs:200};
  const q=fixture.open(conf);
  const id=q.enqueue(item('recover')).task.taskId;
  const abandoned=q.claim();
  assert.equal(q.get(id).attempts,1);
  fixture.close(q);current+=201;
  const reopened=fixture.open(conf);
  await reopened.work({waitMs:0});
  assert.equal(reopened.get(id).attempts,2);
  assert.equal(reopened.get(id).status,'Completed');
  assert.deepEqual(reopened.finish(id,abandoned.token,answer(abandoned)),{stale:true});
});
test('restart holds a possible external action for reconciliation and advances independent tasks',async t=>{
  const fixture=setup(t);let current=10000,calls=0;
  const conf={routes:{lead:route(async a=>{calls++;return answer(a)},false),renewal_check:testRoutes().renewal_check},now:()=>current,leaseMs:100};
  const before=fixture.open(conf);
  const id=before.enqueue(item('uncertain')).task.taskId;
  before.claim(); fixture.close(before); current+=101;
  const after=fixture.open(conf);
  const next=after.enqueue(item('safe','renewal_check')).task.taskId;
  await after.work({waitMs:0});
  assert.equal(after.get(id).status,'Needs Manual Review');
  assert.equal(after.get(id).error,'UNKNOWN_EXTERNAL_OUTCOME');
  assert.equal(after.get(id).attempts,1);
  assert.equal(calls,0);
  assert.equal(after.get(next).status,'Completed');
});
test('retryable worker errors back off and stop after three attempts with same task ID',async t=>{
  const ids=[];
  let now = Date.now();
  const q=setup(t).open({retryBaseMs:2,now:()=>++now,routes:{lead:route(async a=>{
    ids.push(a.taskId);return {...answer(a),status:'failed',errors:[{code:'ETIMEDOUT',message:'synthetic transient error'}]};
  })}});
  const {task}=q.enqueue(item('retry'));
  await q.work({waitMs:200});
  assert.equal(q.get(task.taskId).attempts,3);
  assert.equal(q.get(task.taskId).status,'Failed');
  assert.equal(q.get(task.taskId).error,'RETRY_LIMIT');
  assert.deepEqual(ids,Array(3).fill(task.taskId));
});
test('missing verification and mismatched worker envelopes are never completed',async t=>{
  const q=setup(t).open({routes:{lead:route(async a=>a.input.bad?{...answer(a),taskId:'wrong'}:{...answer(a),verification:[]})}});
  const a=q.enqueue(item('empty')).task.taskId,b=q.enqueue(item('wrong','lead',{bad:true})).task.taskId;
  await q.work();
  assert.equal(q.get(a).status,'Needs Manual Review');
  assert.equal(q.get(b).error,'INVALID_WORKER_ENVELOPE');
});
test('knowledge keys and the one-shot Notion create claim persist across reopen',async t=>{
  const fixture=setup(t),seen=[];
  const conf={routes:{opportunity_scan:route(async a=>{
    seen.push(a.input.knownFindingKeys);
    return {...answer(a,'Intelligence'),result:{newFindingKeys:['known']}}
  },true,'Intelligence')}};
  const a=fixture.open(conf);
  const id=a.enqueue(item('scan-a','opportunity_scan')).task.taskId;
  await a.work();
  assert.equal(a.claimNotionCreate(id),true);
  const {eventSeq}=a.projection(id);
  a.acknowledgeNotion(id,'00000000-0000-0000-0000-000000000001',eventSeq);
  fixture.close(a);
  const b=fixture.open(conf);
  assert.equal(b.claimNotionCreate(id),false);
  assert.equal(b.projection(id).receipt.event_seq,eventSeq);
  assert.throws(()=>b.acknowledgeNotion(id,'00000000-0000-0000-0000-000000000002',eventSeq),/mismatch/);
  b.enqueue(item('scan-b','opportunity_scan'));await b.work();
  assert.deepEqual(seen,[[],['known']]);
});

test('combined queue and journal advances the same canonical page across processes',async t=>{
  const {syncExecutionTaskLog}=await import('../src/execution/publishTaskLog.js');
  const fixture=setup(t),pages=new Map(); let creates=0, updates=0;
  const controlDir = mkdtempSync(join(tmpdir(), 'dotty-notion-control-'));
  t.after(() => rmSync(controlDir, { recursive: true, force: true }));
  const controlPath = join(controlDir, 'control.sqlite');
  assert.equal(restoreDeliveryGuard({ dbPath: fixture.dbPath, controlPath, testRun: true, operation: 'enroll' }).state,
    'Fixture Enrolled');
  const transport={
    findByTaskId:async taskId=>({complete:true,pages:pages.has(taskId)?[{id:pages.get(taskId).id,taskId}]:[]}),
    createPage:async properties=>{
      creates++;
      const page={id:'00000000-0000-0000-0000-000000000001',properties};
      pages.set(properties['Task ID'],page);
      return page;
    },
    updatePage:async(id,properties)=>{
      updates++;
      assert.equal(pages.get(properties['Task ID']).id,id);
      pages.get(properties['Task ID']).properties=properties;
    }
  };
  const first=fixture.open({routes:testRoutes()});
  const id=first.enqueue(item('journal','renewal_check')).task.taskId;
  await syncExecutionTaskLog(first,transport,{controlPath});
  assert.equal(pages.get(id).properties.Status,'Received');fixture.close(first);
  await cli(fixture.dbPath,'work',{});
  const second=fixture.open({routes:testRoutes()});
  await syncExecutionTaskLog(second,transport,{controlPath});
  assert.equal(pages.get(id).properties.Status,'Completed');
  assert.deepEqual(await syncExecutionTaskLog(second,transport,{controlPath}),[]);
  assert.equal(creates,1);assert.equal(updates,1);
});

test('real Intelligence worker findings deduplicate across separate queue processes', async (t) => {
  const { dbPath } = setup(t);
  const input = { threads: [{
    title: 'How do I get an old eviction record removed from tenant screening?',
    url: 'https://example.org/research/eviction-record',
  }] };
  await cli(dbPath, 'enqueue', [item('research-1', 'opportunity_scan', input)]);
  const [first] = await cli(dbPath, 'work');
  assert.equal(first.task.status, 'Completed');
  assert.equal(first.task.result.opportunities.length, 1);
  await cli(dbPath, 'enqueue', [item('research-2', 'opportunity_scan', input)]);
  const [second] = await cli(dbPath, 'work');
  assert.equal(second.task.status, 'Completed');
  assert.equal(second.task.result.duplicatesSkipped, 1);
  assert.deepEqual(second.task.result.opportunities, []);
});

test('the durable queue rejects all email and delivery action assignments', (t) => {
  const queue = setup(t).open({ routes: testRoutes() });
  for (const type of ['email', 'email_draft', 'send_email', 'zoho-mail:createDraft', 'zoho-mail:sendEmail']) {
    assert.throws(() => queue.enqueue({ ...item('mail', type), approved: true }), /Unapproved test assignment/);
  }
  assert.deepEqual(queue.list(), []);
});
