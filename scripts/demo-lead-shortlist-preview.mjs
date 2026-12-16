// Offline preview only. Uses synthetic input, a new temporary ledger, and stdout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.length !== 2) throw new Error('This preview accepts no input or destination');
const dir = mkdtempSync(join(tmpdir(), 'shortlist-preview-'));
const db = join(dir, 'demo.sqlite');
const cli = fileURLToPath(new URL('./run-persistent-queue.mjs', import.meta.url));
const product = 'eviction-data-suppression-kit';
const asOf = '2026-12-16'; // fixed test clock
const cases = [
  ['referral', null, 'program_fit_only'],
  ['match', { kind: 'annual_license_request', product }, 'synthetic_match_for_review'],
  ['wrong-scope', { kind: 'screening_service_request', product }, 'hold'],
  ['wrong-product', { kind: 'annual_license_request', product: 'unrelated' }, 'hold'],
  ['expired', { kind: 'annual_license_request', product, closes: '2026-12-15' }, 'hold'],
];
const assignments = cases.map(([tag]) => ({
  type: 'lead', testRun: true, idempotencyKey: 'dotty-fixture-shortlist-20261216-' + tag,
  input: {fields:{organizationId: 'fixture-' + tag, message:
    'Housing case management helps renters facing barriers from old eviction records and tenant screening reports.'}},
}));
const signals = new Map(cases.flatMap(([tag, extra], i) => !extra ? [] : [[assignments[i].idempotencyKey, {
  origin: 'fixed_demo', organizationId: 'fixture-' + tag, issued: '2026-12-15', closes: '2026-12-18', ...extra,
}]]));
function project(t) {
  if (t.testRun !== true || t.type !== 'lead') throw new Error('Non-fixture result');
  let disposition = 'hold';
  const p = t.result?.product?.id;
  const signal = signals.get(t.idempotencyKey);
  if (t.status === 'Completed' && t.verification?.length && t.verification.every(v => v.passed === true) && p) {
    if (!signal) disposition = 'program_fit_only';
    else if (signal.origin === 'fixed_demo' && signal.kind === 'annual_license_request' && signal.product === p &&
      signal.organizationId === t.result.rawLead?.fields?.organizationId && signal.issued <= asOf && asOf <= signal.closes)
      disposition = 'synthetic_match_for_review';
  }
  return {taskId:t.taskId, disposition, attempts:t.attempts, startedAt:t.startedAt, finishedAt:t.finishedAt};
}
const queue = (command, value) => JSON.parse(execFileSync(process.execPath,
  [cli,command,db,JSON.stringify(value)],{encoding:'utf8',env:{NODE_ENV:'test'}}));
try {
  const intake = queue('enqueue',assignments);
  assert.equal(intake.length,cases.length);
  const work = queue('work',{limit:cases.length,waitMs:0});
  const rows = work.map(x=>project(x.task));
  const repeat = queue('enqueue',assignments);
  const after = queue('work',{limit:cases.length,waitMs:0});
  assert.deepEqual(rows.map(row=>row.disposition),cases.map(c=>c[2]));
  assert.ok(rows.every((r,i)=>r.attempts===1 && r.taskId===intake[i].task.taskId &&
    repeat[i].duplicate===true && r.taskId===repeat[i].task.taskId));
  assert.deepEqual(after,[]);
  console.log(JSON.stringify({
    mode:'offline_fixture_preview',
    shortlist:rows.filter(r=>r.disposition==='synthetic_match_for_review'),
    otherDispositions:rows.filter(r=>r.disposition!=='synthetic_match_for_review'),
    duplicatesBlocked:repeat.length, executedAfterRestart:after.length,
  },null,2));
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
