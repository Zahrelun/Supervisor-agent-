import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runControlledAssignment } from '../src/tasks/controlledAssignment.js';
import { controlledDelivery, restoreDeliveryGuard, CONTROLLED_SCENARIO_ID } from '../src/tasks/controlledDelivery.js';

function fixture(t, key='delivery-fixture', scenarioId=CONTROLLED_SCENARIO_ID) {
  const dir = mkdtempSync(join(tmpdir(), 'supervisor-delivery-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  for (const path of ['ledger','control']) mkdirSync(join(dir,path));
  const task = {dbPath:join(dir,'ledger','test.sqlite'),controlPath:join(dir,'control','guard.sqlite'),
    key,testRun:true,binding:{scenarioId,notionId:evidence.notionId,sheetRow:evidence.sheetRow}};
  assert.equal(restoreDeliveryGuard({...task,operation:'enroll'}).state,'Fixture Enrolled');
  const access = (operation,evidence) => controlledDelivery({...task,operation,evidence});
  return {task,access};
}
const evidence = {scenarioId:CONTROLLED_SCENARIO_ID, taskId:'delivery-fixture',
  executionId:'a'.repeat(32), notionId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', executedAt:'2026-12-03T21:00:00Z',
  sheetRow:3, status:'success'};

test('an interrupted or ambiguous Make call cannot be dispatched again', async t => {
  const {task,access} = fixture(t);
  await runControlledAssignment(task);
  assert.equal(access('reserve').allowed,true);
  assert.equal(access('reserve').allowed,false);
  assert.equal(access('inspect').delivery.state,'Dispatching');
  assert.throws(()=>access('verify',evidence),/conflicts/);
});
test('receipt and matching verification survive reopening; verification cannot resend', async t => {
  const {task,access} = fixture(t);
  await runControlledAssignment(task);
  access('reserve');
  access('receipt',evidence);
  assert.throws(()=>access('receipt',{executionId:'c'.repeat(32)}),/conflicts/);
  assert.throws(()=>access('verify',{...evidence,taskId:'wrong'}),/evidence/);
  assert.throws(()=>access('verify',{...evidence,sheetRow:5}),/reserved destination/);
  assert.equal(access('verify',evidence).delivery.state,'Verified');
  assert.equal(access('verify',evidence).delivery.sheet_row,3);
  assert.equal(access('reserve').allowed,false);
});
test('failed fixture cannot request delivery', async t => {
  const {task,access} = fixture(t);
  await runControlledAssignment({...task,mode:'permanent'});
  assert.equal(access('reserve').reason,'LOCAL_VERIFICATION_REQUIRED');
});

test('canonical intake can reserve only its fixed update-in-place scenario', async t => {
  const {CANONICAL_INTAKE_TEST_ID,CANONICAL_INTAKE_TEST_KEY} = await import('../src/tasks/controlledDelivery.js');
  const {task:input} = fixture(t,CANONICAL_INTAKE_TEST_KEY,CANONICAL_INTAKE_TEST_ID);
  await runControlledAssignment(input);
  const pass = controlledDelivery({...input,operation:'reserve',scenarioId:1});
  assert.equal(pass.scenarioId,CANONICAL_INTAKE_TEST_ID);
  assert.equal(pass.delivery.scenario_id,CANONICAL_INTAKE_TEST_ID);
  const receipt = {...evidence,taskId:input.key};
  controlledDelivery({...input,operation:'receipt',evidence:receipt});
  assert.throws(()=>controlledDelivery({...input,operation:'verify',evidence:receipt}),/evidence/);
  assert.equal(controlledDelivery({...input,operation:'verify',evidence:{...receipt,scenarioId:CANONICAL_INTAKE_TEST_ID}}).delivery.state,'Verified');
  assert.equal(controlledDelivery({...input,operation:'reserve'}).allowed,false);
});

test('preexisting reservation receipts keep their original scenario and block redispatch', async t => {
  const {DatabaseSync} = await import('node:sqlite');
  const {task,access} = fixture(t);
  await runControlledAssignment(task);
  const db = new DatabaseSync(task.dbPath);
  db.exec(`CREATE TABLE controlled_deliveries (
    task_key TEXT PRIMARY KEY, state TEXT NOT NULL, reserved_at TEXT NOT NULL,
    execution_id TEXT, executed_at TEXT, notion_id TEXT, sheet_row INTEGER, verified_at TEXT
  ); INSERT INTO controlled_deliveries VALUES (
    'delivery-fixture','Awaiting verification','2026-12-03T20:00:00Z',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',NULL,NULL,NULL,NULL
  );`);
  db.close();
  assert.equal(access('inspect').delivery.scenario_id,CONTROLLED_SCENARIO_ID);
  assert.equal(access('inspect').delivery.execution_id,evidence.executionId);
  assert.equal(access('reserve').allowed,false);
});
