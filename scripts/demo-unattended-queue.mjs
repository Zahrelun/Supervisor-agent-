// Runs only synthetic assignments in an isolated ledger. No server or connectors.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ExecutionQueue } from '../src/execution/queue.js';
import { testRoutes } from '../src/execution/testRoutes.js';

const fixtures = [
  { type: 'lead', input: { fields: { message: 'LIHEAP denied me over missing documentation' } } },
  { type: 'renewal_check', input: {} },
  { type: 'content_request', input: {
    problem: 'A tenant needs help interpreting a screening record',
    pillar: 'Housing & Tenant Rights',
    verified: true,
    sources: [{ url: 'https://example.org/fixture', title: 'Synthetic reference' }],
    formats: ['blog_post'],
  } },
].map((fixture, index) => ({ ...fixture, testRun: true, idempotencyKey: 'demo-' + (index + 1) }));

const exec = promisify(execFile);
const dir = await mkdtemp(join(tmpdir(), 'supervisor-unattended-'));
const dbPath = join(dir, 'queue.sqlite');
const cli = fileURLToPath(new URL('./run-persistent-queue.mjs', import.meta.url));
async function command(action, arg) {
  const args = [cli, action, dbPath];
  if (arg !== undefined) args.push(JSON.stringify(arg));
  const { stdout } = await exec(process.execPath, args, { timeout: 30_000 });
  return JSON.parse(stdout);
}

try {
  const intake = await command('enqueue', fixtures);
  const completed = await command('work', { limit: 20 });
  assert.equal(completed.length, 3);
  for (const { task, duplicate } of intake) {
    assert.equal(duplicate, false);
    const execution = completed.find(({ task: completedTask }) => completedTask.taskId === task.taskId);
    assert.equal(execution?.task.status, 'Completed');
    assert.equal(execution.task.attempts, 1);
    assert.ok(execution.task.verification.length > 0);
    assert.ok(execution.task.verification.every(({ passed }) => passed === true));
  }

  // Separate Node processes reopen the same ledger to replay intake and run work again.
  const replay = await command('enqueue', fixtures);
  assert.deepEqual(replay.map(({ task }) => task.taskId), intake.map(({ task }) => task.taskId));
  assert.ok(replay.every(({ duplicate }) => duplicate));
  const restarted = await command('work', { limit: 20 });
  assert.deepEqual(restarted, []);

  const queue = new ExecutionQueue({ dbPath, routes: testRoutes() });
  try {
    const summaries = queue.list().map(({ worker, status, attempts, taskId, verification }) => {
      assert.equal(attempts, 1);
      const events = queue.events(taskId).map((event) => event.status);
      assert.deepEqual(events, ['Received', 'Routed', 'In Progress', 'Verified', 'Completed', 'Duplicate Blocked']);
      return { worker, status, attempts, verificationChecks: verification.length };
    });
    console.log(JSON.stringify({ completed: summaries, afterRestart: restarted.length, duplicateIntakes: replay.length }, null, 2));
  } finally {
    queue.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
