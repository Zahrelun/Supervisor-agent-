/* Offline fixture only. Private-sheet layout, simulated in a disposable SQLite
   database. No caller input, credentials, URLs to real services or connectors. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

if (process.argv.length !== 2) throw new Error('Fixture accepts no inputs or destinations');
const dir = mkdtempSync(join(tmpdir(), 'shortlist-amendments-'));
const queuePath = join(dir, 'queue.sqlite');
const mockPath = join(dir, 'projection.sqlite');
const cli = fileURLToPath(new URL('./run-persistent-queue.mjs', import.meta.url));
const product = 'eviction-data-suppression-kit';
const source = 'fixture-notice-20261217-001';
const org = 'Fictional Housing Program';
const asOf = '2026-12-17';
const pilotKey = source + ':' + product;
const date = '2026-12-17';
const headers = ['Review decision','Organization','Program','Verified public evidence',
  'Possible U See It resource','Before any outreach','Public source','Additional source',
  'Supervisor status','Task ID','Pilot key','Run date (UTC)'];
const versions = [
  {seq:1, scope:'annual_license_request', closes:'2026-12-20', decision:'review_only'},
  {seq:2, scope:'screening_service_request', closes:'2026-12-20', decision:'hold_scope'},
  {seq:3, scope:'annual_license_request', closes:'2026-12-16', decision:'hold_deadline'},
  {seq:4, scope:'annual_license_request', closes:'2026-12-21', decision:'review_only'},
];

const queue = (command, value) => JSON.parse(execFileSync(process.execPath,
  [cli,command,queuePath,JSON.stringify(value)], {encoding:'utf8',env:{NODE_ENV:'test'}}));
function project(task, v) {
  assert.equal(task.testRun, true);
  assert.equal(task.type, 'lead');
  assert.equal(task.status, 'Completed');
  assert.equal(task.attempts, 1);
  assert.ok(task.verification.length && task.verification.every(x=>x.passed===true));
  assert.equal(task.result.product.id, product);
  assert.equal(task.result.rawLead.fields.organizationId, source);
  assert.equal(task.idempotencyKey, pilotKey+'-v'+v.seq);
  const decision = v.scope !== 'annual_license_request' ? 'hold_scope'
    : v.closes < asOf ? 'hold_deadline' : 'review_only';
  const row = [decision, org, 'Housing stabilization', 'Synthetic notice v'+v.seq,
    product,'No outreach in fixture', 'https://example.invalid/notices/001', '',
    task.status, task.taskId, pilotKey, date];
  assert.equal(row.length, headers.length);
  return row;
}
function withMock(fn) {
  const db = new DatabaseSync(mockPath);
  try {
    db.exec('CREATE TABLE IF NOT EXISTS projection (pilot_key TEXT PRIMARY KEY, revision INTEGER NOT NULL, row_json TEXT NOT NULL)');
    return fn(db);
  } finally { db.close(); }
}
function upsert(task, v) {
  const row = project(task,v);
  return withMock(db => db.prepare(
    'INSERT INTO projection VALUES (?, ?, ?) ON CONFLICT(pilot_key) DO UPDATE SET revision=excluded.revision, row_json=excluded.row_json WHERE excluded.revision > projection.revision'
  ).run(pilotKey,v.seq,JSON.stringify(row)).changes);
}
const read = () => withMock(db=>db.prepare('SELECT * FROM projection').all());
const assignment = v => ({
  type:'lead', testRun:true, idempotencyKey:pilotKey+'-v'+v.seq,
  input:{fields:{organizationId:source,message:'Housing case management helps renters facing barriers from old eviction records and tenant screening reports.'}},
});
try {
  const rejected = [];
  const ids = [];
  const observed = [];
  const completed = [];
  for (const v of versions) {
    const [entry] = queue('enqueue',[assignment(v)]);
    assert.equal(entry.duplicate,false);
    const [job] = queue('work',{limit:1,waitMs:0});
    const task = job.task;
    assert.equal(task.taskId, entry.task.taskId);
    assert.equal(upsert(task,v),1);
    const rows = read();
    assert.equal(rows.length,1);
    const [decision] = JSON.parse(rows[0].row_json);
    assert.equal(decision,v.decision);
    assert.equal(rows[0].revision,v.seq);
    completed.push({task,v});
    ids.push(task.taskId);
    observed.push({revision:v.seq,decision,taskId:task.taskId,attempts:task.attempts,
      startedAt:task.startedAt,finishedAt:task.finishedAt});
    const [dupe] = queue('enqueue',[assignment(v)]);
    assert.equal(dupe.duplicate,true);
    assert.equal(dupe.task.taskId,task.taskId);
    rejected.push(dupe.task.taskId);
  }
  assert.equal(new Set(ids).size,4);
  for (const {task,v} of completed) assert.equal(upsert(task,v),0);
  const final = read();
  assert.equal(final.length,1);
  assert.equal(final[0].revision,4);
  assert.equal(JSON.parse(final[0].row_json)[0],'review_only');
  const after = queue('work',{limit:4,waitMs:0});
  assert.deepEqual(after,[]);
  console.log(JSON.stringify({mode:'offline_mock_sheet', observed,
    rows:final.length, duplicateIntakesBlocked:rejected.length,
    replayOrStaleWritesBlocked:completed.length, executedAfterRestart:after.length,
    providerCalls:0},null,2));
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
