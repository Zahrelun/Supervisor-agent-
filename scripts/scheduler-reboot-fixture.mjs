import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { uptime } from 'node:os';

const [mode, runner, evidencePath, expectedSid] = process.argv.slice(2);
const dbPath = join(dirname(evidencePath), 'reboot.sqlite');
const seedPath = join(dirname(evidencePath), 'seed.json');
const bootTime = () => Date.now() - uptime() * 1000;
const batch = [
  { idempotencyKey: 'scheduler-reboot-lead', type: 'lead', testRun: true,
    input: { fields: { message: 'Synthetic LIHEAP case, denied over documentation' } } },
  { idempotencyKey: 'scheduler-reboot-renewal', type: 'renewal_check', testRun: true, input: {} },
];
const queue = (action, input) => JSON.parse(execFileSync(process.execPath, [
  runner, action, dbPath, ...(input === undefined ? [] : [JSON.stringify(input)]),
], { encoding: 'utf8' }));

if (mode === 'seed') {
  const intake = queue('enqueue', batch);
  assert.ok(intake.every(row => !row.duplicate));
  writeFileSync(seedPath, JSON.stringify({ bootTime: bootTime(), ids: intake.map(row => row.task.taskId) }), { flag: 'wx' });
} else if (mode === 'work') {
  const whoami = join(process.env.SystemRoot, 'System32', 'whoami.exe');
  const identity = execFileSync(whoami, ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
  const sid = identity.match(/S-1-[0-9-]+/)?.[0];
  assert.equal(sid, expectedSid);
  const drained = queue('work', { limit: 10 });
  const evidence = { at: new Date().toISOString(), bootTime: bootTime(), sid,
    drained: drained.map(({ task }) => task.taskId) };
  writeFileSync(evidencePath, JSON.stringify(evidence) + '\n', { flag: 'a' });
} else if (mode === 'verify') {
  const seed = JSON.parse(readFileSync(seedPath, 'utf8'));
  const runs = readFileSync(evidencePath, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const postReboot = runs.filter(run => run.bootTime > seed.bootTime + 5000);
  assert.equal(postReboot.filter(run => run.drained.length).length, 1);
  assert.ok(postReboot.every(run => run.sid === expectedSid));
  const tasks = queue('list');
  assert.equal(tasks.length, 2);
  assert.deepEqual(tasks.map(task => task.taskId).sort(), [...seed.ids].sort());
  assert.ok(tasks.every(task => task.status === 'Completed' && task.attempts === 1 &&
    task.verification.length && task.verification.every(check => check.passed)));
  assert.deepEqual(postReboot.flatMap(run => run.drained).sort(), [...seed.ids].sort());
  const replay = queue('enqueue', batch);
  assert.ok(replay.every(row => row.duplicate));
  assert.deepEqual(replay.map(row => row.task.taskId), seed.ids);
  assert.deepEqual(queue('work', { limit: 10 }), []);
  console.log(JSON.stringify({ seed, postReboot, duplicates: replay.length, afterReplay: 0 }, null, 2));
} else {
  throw new Error('Expected seed, work or verify mode.');
}
