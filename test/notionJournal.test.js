import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toNotionTaskProperties, writeNotionTaskSnapshot } from '../src/execution/notionJournal.js';

const pageId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const nextId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const data = {
  taskId: 'T-001', type: 'lead', worker: 'Lead Classifier', status: 'Completed',
  idempotencyKey: 'fixture:queue-1', testRun: true, attempts: 2,
  startedAt: '2026-12-04T09:00:00-06:00', finishedAt: '2026-12-04T15:00:01Z',
  makeExecutionId: 'f'.repeat(32),
  verification: [{check: 'private check description', passed: true}],
  sources: [{url: 'https://example.test/?token=private'}],
  result: {raw: 'name and address'},
};
const findOne = async () => ({complete:true,pages:[{id:pageId,taskId:data.taskId}]});
const findNone = async () => ({complete:true,pages:[]});

test('maps the shared lifecycle contract without leaking raw output, source URLs or worker input', () => {
  const out = toNotionTaskProperties(data);
  assert.deepEqual(out, {
    Task: 'TEST ONLY: lead T-001', 'Task ID':'T-001', 'Idempotency Key':'fixture:queue-1',
    'Assignment Type':'lead', Worker:'Lead Classifier', Status:'Completed', Attempts:2,
    'Test Run':'__YES__', Error:'', 'Result Summary':'Completed. 1/1 verification checks passed; 1 source(s) recorded.',
    'Make Execution ID':'f'.repeat(32), 'date:Started:start':'2026-12-04T15:00:00.000Z',
    'date:Started:is_datetime':1, 'date:Finished:start':'2026-12-04T15:00:01.000Z',
    'date:Finished:is_datetime':1,
  });
  const known = toNotionTaskProperties({...data,status:'Needs Manual Review',
    error:{code:'uncertain_external_outcome',message:'sensitive'}});
  assert.equal(known.Error,'uncertain_external_outcome');
  const unknown = toNotionTaskProperties({...data,status:'Failed',
    error:{code:'not_allowlisted',message:'sensitive'}});
  assert.doesNotMatch(JSON.stringify(unknown), /sensitive|not_allowlisted/);
});

test('does not invent a Make execution ID or erase an established remote ID', () => {
  const out = toNotionTaskProperties({...data,makeExecutionId:null,finishedAt:null});
  assert.equal(out['Make Execution ID'],undefined);
  assert.equal(out['date:Finished:start'],undefined);
});

test('refuses malformed queue evidence before touching Notion', async () => {
  for (const bad of [{testRun:'YES'},{attempts:-1},{status:'bogus'},{startedAt:'yesterday'}]) {
    await assert.rejects(() => writeNotionTaskSnapshot({...data,...bad},{findByTaskId:()=>assert.fail('lookup not expected')}));
  }
});

test('updates the one canonical matching page and does not create', async () => {
  const transport = {
    findByTaskId:findOne,
    updatePage:async (id, props) => {assert.equal(id,pageId);assert.equal(props.Status,'Completed');assert.equal(props.Task,undefined);},
    claimCreate:async () => assert.fail('not needed'),
  };
  assert.deepEqual(await writeNotionTaskSnapshot(data,transport), {state:'updated',pageId});
});

test('incomplete lookup, duplicate pages and uncertain page identity fail closed', async () => {
  for (const [lookup,reason] of [
    [{pages:[]},'lookup_incomplete'],
    [{complete:true,pages:[{id:pageId},{id:nextId}]},'duplicate_task_pages'],
    [{complete:true,pages:[{id:pageId,taskId:'wrong'}]},'page_not_confirmed'],
    [{complete:true,pages:[null]},'page_not_confirmed'],
  ]) {
    const result = await writeNotionTaskSnapshot(data, {
      findByTaskId:async () => lookup,
      createPage:async () => assert.fail('unexpected create'),
      updatePage:async () => assert.fail('unexpected update'),
    });
    assert.equal(result.reason,reason);
  }
});

test('a lost create acknowledgement never lets a repeated dispatch create again', async () => {
  let claimed = false, visible = false, creates = 0, updates = 0;
  const transport = {
    findByTaskId:async () => visible ? findOne() : findNone(),
    claimCreate:async id => {
      assert.equal(id,data.taskId);
      if (claimed) return false;
      claimed = true;
      return true;
    },
    createPage:async () => { creates++; throw Error('response lost'); },
    updatePage:async id => { assert.equal(id,pageId); updates++; },
  };
  assert.equal((await writeNotionTaskSnapshot(data,transport)).reason,'create_unconfirmed');
  assert.equal((await writeNotionTaskSnapshot(data,transport)).reason,'prior_create_requires_reconciliation');
  visible = true;
  assert.deepEqual(await writeNotionTaskSnapshot(data,transport),{state:'updated',pageId});
  assert.equal(creates,1);
  assert.equal(updates,1);
});

test('cannot create without an explicitly persisted create claim', async () => {
  let called = 0;
  const transport = { findByTaskId:findNone,createPage:async () => { called++; return {id:pageId}; } };
  assert.equal((await writeNotionTaskSnapshot(data,transport)).reason,'create_not_authorized');
  assert.equal(called,0);
  assert.deepEqual(await writeNotionTaskSnapshot(data,{...transport,claimCreate:async () => true}),{state:'created',pageId});
  assert.equal(called,1);
});

test('a page that appears while claiming creation is reused without another create', async () => {
  let claimed = false;
  const transport = {
    findByTaskId:async () => claimed ? findOne() : findNone(),
    claimCreate:async () => { claimed = true; return true; },
    updatePage:async id => { assert.equal(id,pageId); },
    createPage:async () => assert.fail('unexpected create'),
  };
  assert.deepEqual(await writeNotionTaskSnapshot(data,transport),{state:'updated',pageId});
});

test('two simultaneous missing-row lookups still make at most one create attempt', async () => {
  let claimed = false, creates = 0;
  const transport = {
    findByTaskId:findNone,
    claimCreate:async () => {
      if (claimed) return false;
      claimed = true;
      return true;
    },
    createPage:async () => { creates++; return {id:pageId}; },
  };
  const results = await Promise.all([writeNotionTaskSnapshot(data,transport),writeNotionTaskSnapshot(data,transport)]);
  assert.equal(creates,1);
  assert.deepEqual(results.map(r=>r.state).sort(),['created','needs_manual_review']);
});
