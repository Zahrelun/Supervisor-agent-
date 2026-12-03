import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runControlledAssignment } from '../src/tasks/controlledAssignment.js';
import { controlledDelivery, CONTROLLED_SCENARIO_ID } from '../src/tasks/controlledDelivery.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'supervisor-delivery-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const task = {dbPath:join(dir,'test.sqlite'), key:'delivery-fixture', testRun:true};
  const access = (operation,evidence) => controlledDelivery({...task,operation,evidence});
  return {task,access};
}
const evidence = {scenarioId:CONTROLLED_SCENARIO_ID, taskId:'delivery-fixture',
  executionId:'a'.repeat(32), notionId:'b'.repeat(32), executedAt:'2026-12-03T21:00:00Z',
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
  assert.equal(access('verify',evidence).delivery.state,'Verified');
  assert.equal(access('verify',evidence).delivery.sheet_row,3);
  assert.equal(access('reserve').allowed,false);
});
test('failed fixture cannot request delivery', async t => {
  const {task,access} = fixture(t);
  await runControlledAssignment({...task,mode:'permanent'});
  assert.throws(()=>access('reserve'),/Local verification/);
});
