# Independent concurrent-worker and recovery test

Test-only run on 2026-12-05 UTC, Linux, Git/Bash and Node 24.22.3 with built-in SQLite. Fresh checkout of `codex/integration-qa` at `5f88f1085bc57508979bd8f0deeba148282a2db1` (code parent `e4cae2a2125ce6cb67b28e43f34a1661d43d5fac`). No credentials, provider APIs, production data or listeners.

## Results

- `npm test`: 141 passed, zero failed or skipped. `bash scripts/check-no-secrets.sh` and `git diff --check` passed.
- A single driver submitted two unrelated assignments and started two Node child processes against one private SQLite ledger. The barrier held both real fixture routes long enough to observe the exact same SQLite snapshot containing both rows In Progress simultaneously. Both subsequently finished once with all three verification checks passing. Each worker process claims one task; a single queue runner alone drains serially.
- Fresh queue instance reopened the same ledger: two duplicate receipts with original task IDs; zero repeated executions.
- A separate disposable ledger simulated losing a process after an external-capable claim, without performing an external action. Its expired lease moved to Needs Manual Review and the replacement process made zero redispatches. The next eligible assignment remained runnable; it recovered from a single synthetic transient timeout and completed on attempt 2. This is bounded fault recovery, not autonomous code repair.
- No Make execution, production deployment, user-host verification or publishing. The previously verified public shortlist and live test were neither touched nor rerun.

```json
{
  "concurrentCheckedAt": "2026-12-05T15:02:40.339Z",
  "workers": [
    {
      "type": "renewal_check",
      "taskId": "DOTTY-900aba1b-ded3-47f8-8f61-7513f3a2814a",
      "pid": 17,
      "startedAt": "2026-12-05T15:02:40.337Z"
    },
    {
      "type": "lead",
      "taskId": "DOTTY-5faf25c6-feb6-45bf-a9f6-dad50d58d893",
      "pid": 18,
      "startedAt": "2026-12-05T15:02:40.332Z"
    }
  ],
  "completed": [
    {
      "id": "DOTTY-5faf25c6-feb6-45bf-a9f6-dad50d58d893",
      "worker": "Lead Classifier",
      "attempts": 1,
      "checks": 3
    },
    {
      "id": "DOTTY-900aba1b-ded3-47f8-8f61-7513f3a2814a",
      "worker": "Renewal",
      "attempts": 1,
      "checks": 3
    }
  ],
  "duplicates": 2,
  "afterRestart": 0,
  "faults": {
    "transient": {
      "id": "DOTTY-8db293e6-6d56-4bcb-9ba6-8be04dbfa0d3",
      "status": "Completed",
      "attempts": 2
    },
    "uncertain": {
      "id": "DOTTY-8a9944de-0274-4270-a51c-134c0eecec4c",
      "status": "Needs Manual Review",
      "attempts": 1,
      "redispatches": 0
    }
  },
  "finishedAt": "2026-12-05T15:02:40.368Z"
}
```

## Reproduce

```sh
git clone --branch codex/integration-qa --single-branch https://github.com/Zahrelun/Supervisor-agent-.git supervisor-rc
cd supervisor-rc
git checkout --detach 5f88f1085bc57508979bd8f0deeba148282a2db1
node --version
npm test
bash scripts/check-no-secrets.sh
git diff --check
# Save the harness below as dec05-independent.mjs at the checkout root.
node dec05-independent.mjs
```

The harness removes only its own temporary directory. A preliminary invocation found a harness-side IPC tuple destructuring error before any assertion of completion or externally connected work; corrected it to read only the message value, then reran successfully.

```js
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ExecutionQueue } from './src/execution/queue.js';
import { testRoutes } from './src/execution/testRoutes.js';

const fixtures = [
  {type:'lead',testRun:true,idempotencyKey:'dec05-lead',input:{fields:{message:'LIHEAP denied me over missing documentation'}}},
  {type:'renewal_check',testRun:true,idempotencyKey:'dec05-renewal',input:{}},
];

async function child(dbPath) {
  const routes = testRoutes();
  for (const [type, route] of Object.entries(routes)) {
    const execute = route.execute;
    route.execute = async (assignment) => {
      const proceed = once(process, 'message');
      process.send({type, taskId:assignment.taskId, pid:process.pid, startedAt:new Date().toISOString()});
      await proceed;
      return execute(assignment);
    };
  }
  const q = new ExecutionQueue({dbPath,routes});
  try { assert.ok(await q.runNext()); }
  finally { q.close(); process.disconnect(); }
}

async function run() {
  const dir=await mkdtemp(join(tmpdir(),'supervisor-dec05-'));
  const dbPath=join(dir,'queue.sqlite');
  const processes=[];
  const routes=testRoutes();
  let q=new ExecutionQueue({dbPath,routes});
  let parents;
  try {
    const intake=fixtures.map(f=>q.enqueue(f));
    for(let i=0;i<2;i++) {
      const p=fork(fileURLToPath(import.meta.url),['child',dbPath],{stdio:['ignore','ignore','inherit','ipc']});
      processes.push({p,exit:once(p,'exit'),start:once(p,'message')});
    }
    let timer;
    try {
      parents=(await Promise.race([
        Promise.all(processes.map(p=>p.start)),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Two distinct workers did not start')),5000);})
      ])).map(([message])=>message);
    } finally { clearTimeout(timer); }
    assert.equal(new Set(parents.map(v=>v.pid)).size,2);
    assert.deepEqual(parents.map(v=>v.type).sort(),['lead','renewal_check']);
    assert.deepEqual(q.list().map(t=>[t.status,t.attempts]),[['In Progress',1],['In Progress',1]]);
    const concurrentCheckedAt=new Date().toISOString();
    for(const {p} of processes) p.send('continue');
    assert.deepEqual(await Promise.all(processes.map(p=>p.exit)),[[0,null],[0,null]]);
    const completed=q.list();
    assert.equal(completed.length,2);
    for(const t of completed) {
      assert.equal(t.status,'Completed'); assert.equal(t.attempts,1);
      assert.equal(t.verification.length,3); assert.ok(t.verification.every(v=>v.passed));
    }
    q.close();
    q=new ExecutionQueue({dbPath,routes});
    const replay=fixtures.map(f=>q.enqueue(f));
    assert.ok(replay.every(x=>x.duplicate));
    assert.deepEqual(replay.map(x=>x.task.taskId),intake.map(x=>x.task.taskId));
    const again=await q.work({limit:20});
    assert.equal(again.length,0);
    q.close();

    const faultDb=join(dir,'fault.sqlite');
    let now=Date.now();
    let transientExecutions=0, uncertainExecutions=0;
    const faultRoutes=testRoutes();
    const executeLead=faultRoutes.lead.execute;
    faultRoutes.lead.execute=async a=>{
      if (++transientExecutions===1) throw Object.assign(new Error('Controlled temporary fault'),{code:'ETIMEDOUT'});
      return executeLead(a);
    };
    faultRoutes.renewal_check.sideEffectFree=false;
    faultRoutes.renewal_check.execute=async ()=>{uncertainExecutions++;throw new Error('Must not reexecute');};
    const cfg={dbPath:faultDb,routes:faultRoutes,now:()=>now,retryBaseMs:5,leaseMs:100};
    q=new ExecutionQueue(cfg);
    const uncertain=q.enqueue({...fixtures[1],idempotencyKey:'dec05-uncertain'}).task;
    assert.equal(q.claim().taskId,uncertain.taskId); // simulate process loss after dispatch could have started
    const transient=q.enqueue({...fixtures[0],idempotencyKey:'dec05-transient'}).task;
    q.close();
    now+=101;
    q=new ExecutionQueue(cfg);
    await q.runNext();
    now+=500;
    await q.runNext();
    const found=id=>q.list().find(t=>t.taskId===id);
    assert.equal(found(uncertain.taskId).status,'Needs Manual Review');
    assert.equal(found(uncertain.taskId).attempts,1);
    assert.equal(uncertainExecutions,0);
    assert.equal(found(transient.taskId).status,'Completed');
    assert.equal(found(transient.taskId).attempts,2);
    assert.equal(transientExecutions,2);
    console.log(JSON.stringify({concurrentCheckedAt,workers:parents,completed:completed.map(t=>({id:t.taskId,worker:t.worker,attempts:t.attempts,checks:t.verification.length})),duplicates:replay.length,afterRestart:again.length,faults:{transient:{id:transient.taskId,status:'Completed',attempts:2},uncertain:{id:uncertain.taskId,status:'Needs Manual Review',attempts:1,redispatches:0}},finishedAt:new Date().toISOString()},null,2));
  } finally {
    q?.close();
    for(const {p} of processes) if(p.exitCode===null&&p.signalCode===null) p.kill();
    await Promise.allSettled(processes.map(p=>p.exit));
    await rm(dir,{recursive:true,force:true});
  }
}

if(process.argv[2]==='child') await child(process.argv[3]); else await run();
```
