import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { runControlledAssignment } from '../src/tasks/controlledAssignment.js';

const exec = promisify(execFile);
function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'supervisor-fixture-'));
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  return { dbPath: join(dir, 'tasks.sqlite'), key: 'T012-fixture', testRun:true };
}
async function fromFreshProcess(input) {
  const moduleUrl = new URL('../src/tasks/controlledAssignment.js', import.meta.url).href;
  const script = `import {runControlledAssignment} from ${JSON.stringify(moduleUrl)};
    console.log(JSON.stringify(await runControlledAssignment(JSON.parse(process.argv[1]))));`;
  const {stdout} = await exec(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(input)]);
  return JSON.parse(stdout);
}

test('fixture routes through original Supervisor and classifier, then verifies evidence', async t => {
  const result = await runControlledAssignment(sandbox(t));
  assert.equal(result.task.status,'Completed');
  assert.equal(result.task.attempts,1);
  assert.equal(result.task.worker,'Lead Classifier');
  assert.deepEqual(JSON.parse(result.task.evidence), {
    productId:'liheap-doc-explainer', pillar:'Benefits & Systems Navigation', contactSent:false,
  });
});

test('concurrent processes and a fresh replay execute the same key only once', async t => {
  const input = sandbox(t);
  const runs = await Promise.all([fromFreshProcess(input),fromFreshProcess(input)]);
  assert.equal(runs.filter(r=>!r.duplicate).length,1);
  const replay = await fromFreshProcess(input);
  assert.equal(replay.duplicate,true);
  assert.equal(replay.task.attempts,1);
  assert.equal(replay.task.status,'Completed');
  assert.equal((await fromFreshProcess({...input,mode:'permanent'})).conflict,true);
});

test('transient fixture retries once and verifies', async t => {
  const {task} = await runControlledAssignment({...sandbox(t),mode:'transient_once'});
  assert.equal(task.status,'Completed');
  assert.equal(task.attempts,2);
});

test('retry exhaustion stops at three; permanent failure stops at one', async t => {
  const input = sandbox(t);
  const a = await runControlledAssignment({...input,mode:'transient_always'});
  assert.equal(a.task.attempts,3);
  assert.equal(a.task.error,'FIXTURE_RETRY_LIMIT');
  assert.equal(a.task.status,'Failed');
  const b = await runControlledAssignment({...input,key:'permanent',mode:'permanent'});
  assert.equal(b.task.attempts,1);
  assert.equal(b.task.error,'FIXTURE_PERMANENT');
  assert.equal(b.task.status,'Failed');
});

test('rejects non-test requests before execution', async t => {
  await assert.rejects(runControlledAssignment({...sandbox(t),testRun:false}),/Explicit test mode/);
});

test('expired local fixture is reclaimed by a fresh process; prior attempt is counted', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const input = sandbox(t);
  await runControlledAssignment({...input,key:'setup'});
  const db = new DatabaseSync(input.dbPath);
  db.exec("INSERT INTO controlled_tasks (key,mode,status,attempts,started) VALUES ('T012-fixture','success','In Progress',1,'2026-01-01T00:00:00Z'); INSERT INTO controlled_leases VALUES ('T012-fixture','interrupted-owner',0)");
  db.close();
  const result = await fromFreshProcess(input);
  assert.equal(result.duplicate,false);
  assert.equal(result.task.attempts,2);
  assert.equal(result.task.status,'Completed');
});

test('an unexpired local lease cannot be reclaimed', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const input = sandbox(t);
  await runControlledAssignment({...input,key:'setup'});
  const db = new DatabaseSync(input.dbPath);
  db.exec("INSERT INTO controlled_tasks (key,mode,status,attempts,started) VALUES ('T012-fixture','success','In Progress',1,'2026-01-01T00:00:00Z')");
  db.prepare('INSERT INTO controlled_leases VALUES (?,?,?)').run(input.key, 'live-owner', Date.now()+60000);
  db.close();
  const result = await fromFreshProcess(input);
  assert.equal(result.duplicate,true);
  assert.equal(result.task.attempts,1);
  assert.equal(result.task.status,'In Progress');
});
