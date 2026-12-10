import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileControlledDelivery } from '../src/tasks/reconcileControlledDelivery.js';
import { CONTROLLED_SCENARIO_ID } from '../src/tasks/controlledDelivery.js';

const pageId = 'a'.repeat(32);
const executionId = 'b'.repeat(32);
function input() {
  return {
    key:'fixture',
    delivery:{task_key:'fixture',state:'Dispatching',reserved_at:'2026-12-03T00:00:00Z',execution_id:null},
    historyComplete:true,
    notionRows:[{taskId:'fixture',pageId,testRun:true,status:'Completed'}],
    runs:[{scenarioId:CONTROLLED_SCENARIO_ID,notionId:pageId,executionId,
      executedAt:'2026-12-03T00:00:01Z',status:'success',sheetRow:5}],
    sheetRows:[{rowNumber:5,title:'TEST ONLY - Supervisor integration',
      note:`Not a job listing. Task fixture; Notion ${pageId}`}],
  };
}
test('recovers a missing receipt across all three sources', () => {
  const v = reconcileControlledDelivery(input());
  assert.equal(v.state,'Correlated');
  assert.equal(v.evidence.executionId,executionId);
});
test('ambiguous or incomplete provider evidence requires review', () => {
  const a = input();
  a.runs.push({...a.runs[0],executionId:'c'.repeat(32)});
  assert.equal(reconcileControlledDelivery(a).reason,'MAKE_RUN_NOT_UNIQUE');
  assert.equal(reconcileControlledDelivery({...input(),historyComplete:false}).reason,'INCOMPLETE_PROVIDER_EVIDENCE');
});
test('a pre-reservation run or conflicting saved receipt cannot be used', () => {
  const a = input();
  a.runs[0].executedAt = '2026-12-02T00:00:00Z';
  assert.equal(reconcileControlledDelivery(a).reason,'MAKE_RUN_NOT_UNIQUE');
  const b = input();
  b.delivery.execution_id = 'd'.repeat(32);
  assert.equal(reconcileControlledDelivery(b).reason,'MAKE_RESULT_NOT_CONFIRMED');
});
test('a mismatched sheet or non-test Notion page is rejected', () => {
  const a = input();
  a.sheetRows[0].note += ' other';
  assert.equal(reconcileControlledDelivery(a).reason,'SHEET_EVIDENCE_MISMATCH');
  const b = input();
  b.notionRows[0].testRun = false;
  assert.equal(reconcileControlledDelivery(b).reason,'NOTION_NOT_UNIQUE_OR_COMPLETE');
});

test('a reservation bound to canonical intake cannot match an older scenario', () => {
  const a = input();
  a.delivery.scenario_id = 7301455;
  assert.equal(reconcileControlledDelivery(a).reason,'MAKE_RUN_NOT_UNIQUE');
  a.runs[0].scenarioId = 7301455;
  assert.equal(reconcileControlledDelivery(a).state,'Correlated');
});

test('correlation honors the destination saved at guarded reservation', () => {
  const a = input();
  a.delivery.notion_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  a.delivery.sheet_row = 5;
  assert.equal(reconcileControlledDelivery(a).state,'Correlated');
  a.delivery.sheet_row = 4;
  assert.equal(reconcileControlledDelivery(a).reason,'MAKE_RESULT_NOT_CONFIRMED');
  a.delivery.notion_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  assert.equal(reconcileControlledDelivery(a).reason,'RESERVED_DESTINATION_MISMATCH');
});
