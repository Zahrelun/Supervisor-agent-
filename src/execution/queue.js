// Durable, test-only Supervisor queue. Node 24; no network access or production routes.
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { chmodSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { WORKER_IDS, sanitizeError } from '../workers/contract.js';

const types = new Set(['lead','renewal_check','opportunity_scan','problem_scan','content_request','controlled_failure_test']);
const workers = new Set(Object.values(WORKER_IDS));
const publicId = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,99}$/;
const active = 'In Progress';
const iso = t => new Date(t).toISOString();
const clean = error => sanitizeError(error).replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, '[redacted]');
function safeJSON(x, depth=0) {
  if (depth > 24) throw new Error('Input is too deeply nested');
  if (x === null || typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))) return JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map(v=>safeJSON(v,depth+1)).join(',') + ']';
  if (x && typeof x==='object' && [Object.prototype,null].includes(Object.getPrototypeOf(x))) {
    return '{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+safeJSON(x[k],depth+1)).join(',') + '}';
  }
  throw new Error('Input must contain JSON values only');
}
const json = s => s ? JSON.parse(s) : null;

export class ExecutionQueue {
  constructor({ dbPath, routes, now=Date.now, leaseMs=30000, retryBaseMs=1000, workerTimeoutMs=30000 }) {
    if (typeof dbPath!=='string' || !isAbsolute(dbPath) || dbPath.includes('\0')) throw new Error('An absolute durable database path is required');
    if (!Number.isInteger(leaseMs)||leaseMs<100||leaseMs>300000 || !Number.isInteger(retryBaseMs)||retryBaseMs<1||retryBaseMs>60000 || !Number.isInteger(workerTimeoutMs)||workerTimeoutMs<20||workerTimeoutMs>300000) throw new Error('Invalid timing configuration');
    this.routes=new Map(Object.entries(routes??{}));
    this.now=now; this.leaseMs=leaseMs; this.retryBaseMs=retryBaseMs; this.workerTimeoutMs=workerTimeoutMs;
    this.db=new DatabaseSync(dbPath);
    try {
      chmodSync(dbPath,0o600);
      this.db.exec(`PRAGMA busy_timeout=5000;
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS execution_tasks (
          seq INTEGER PRIMARY KEY, task_id TEXT NOT NULL UNIQUE, idempotency_key TEXT NOT NULL UNIQUE,
          fingerprint TEXT NOT NULL, type TEXT NOT NULL, worker TEXT NOT NULL, input TEXT NOT NULL,
          side_effect_free INTEGER NOT NULL, max_attempts INTEGER NOT NULL,
          status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, ready_at INTEGER NOT NULL,
          lease_token TEXT, lease_until INTEGER, created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER,
          envelope TEXT, error TEXT, make_execution_id TEXT
        );
        CREATE INDEX IF NOT EXISTS execution_ready ON execution_tasks(status,ready_at,seq);
        CREATE TABLE IF NOT EXISTS execution_events (
          seq INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES execution_tasks(task_id), status TEXT NOT NULL,
          at INTEGER NOT NULL, attempt INTEGER NOT NULL, detail TEXT
        );
        CREATE TABLE IF NOT EXISTS execution_notion_claims (
          task_id TEXT PRIMARY KEY REFERENCES execution_tasks(task_id), created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS execution_notion_receipts (
          task_id TEXT PRIMARY KEY REFERENCES execution_tasks(task_id), page_id TEXT NOT NULL UNIQUE,
          event_seq INTEGER NOT NULL, recorded_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS execution_finding_keys (key TEXT PRIMARY KEY);
      `);
    } catch(e) { this.db.close(); throw e; }
  }
  close(){ this.db.close(); }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value=fn(); this.db.exec('COMMIT'); return value; }
    catch(e){ this.db.exec('ROLLBACK'); throw e; }
  }
  event(taskId,status,at,attempt,detail=null){
    this.db.prepare('INSERT INTO execution_events(task_id,status,at,attempt,detail) VALUES (?,?,?,?,?)').run(taskId,status,at,attempt,detail);
  }
  row(id){ return this.db.prepare('SELECT * FROM execution_tasks WHERE task_id=?').get(id); }
  snapshot(r) {
    if (!r) return null;
    const e=json(r.envelope);
    return {taskId:r.task_id,idempotencyKey:r.idempotency_key,type:r.type,worker:r.worker,status:r.status,
      attempts:r.attempts,createdAt:iso(r.created_at),startedAt:r.started_at===null?null:iso(r.started_at),
      finishedAt:r.finished_at===null?null:iso(r.finished_at),testRun:true,error:r.error,
      makeExecutionId:r.make_execution_id,result:e?.result??null,verification:e?.verification??[],sources:e?.sources??[]};
  }
  get(id) { return this.snapshot(this.row(id)); }
  list(){ return this.db.prepare('SELECT * FROM execution_tasks ORDER BY seq').all().map(r=>this.snapshot(r)); }
  events(id){ return this.db.prepare('SELECT status,at,attempt,detail FROM execution_events WHERE task_id=? ORDER BY seq').all(id).map(r=>({...r,at:iso(r.at)})); }
  enqueue({type,input={},idempotencyKey,testRun}) {
    const route=this.routes.get(type);
    if (testRun!==true || !types.has(type) || !route || !workers.has(route.worker) || typeof route.execute!=='function') throw new Error('Unapproved test assignment');
    if (typeof idempotencyKey!=='string' || !publicId.test(idempotencyKey)) throw new Error('An explicit idempotency key is required');
    if (!input || typeof input!=='object' || Array.isArray(input)) throw new Error('Assignment input must be an object');
    const serialized=safeJSON(input);
    if (Buffer.byteLength(serialized)>65536) throw new Error('Assignment input exceeds limit');
    const fingerprint=createHash('sha256').update(type+'\0'+serialized).digest('hex');
    return this.tx(()=>{
      const old=this.db.prepare('SELECT * FROM execution_tasks WHERE idempotency_key=?').get(idempotencyKey);
      const now=this.now();
      if(old) {
        if(old.fingerprint!==fingerprint) throw new Error('Idempotency key is already bound to a different assignment');
        this.event(old.task_id,'Duplicate Blocked',now,old.attempts);
        return {duplicate:true,task:this.snapshot(old)};
      }
      const id='DOTTY-'+randomUUID();
      const sideEffectFree=route.sideEffectFree===true;
      const maxAttempts=sideEffectFree?Math.min(3,Math.max(1,Number.isInteger(route.maxAttempts)?route.maxAttempts:3)):1;
      this.db.prepare(`INSERT INTO execution_tasks(task_id,idempotency_key,fingerprint,type,worker,input,side_effect_free,max_attempts,status,ready_at,created_at)
        VALUES(?,?,?,?,?,?,?,?,'Received',?,?)`).run(id,idempotencyKey,fingerprint,type,route.worker,serialized,Number(sideEffectFree),maxAttempts,now,now);
      this.event(id,'Received',now,0);
      return {duplicate:false,task:this.get(id)};
    });
  }
  claim() {
    return this.tx(()=>{
      const now=this.now();
      const stale=this.db.prepare("SELECT * FROM execution_tasks WHERE status='In Progress' AND lease_until<=?").all(now);
      for (const r of stale) {
        const retry=r.side_effect_free===1 && r.attempts<r.max_attempts;
        const state=retry?'Routed':r.side_effect_free===1?'Failed':'Needs Manual Review';
        const reason=retry?'LEASE_EXPIRED_REQUEUED':r.side_effect_free===1?'RETRY_LIMIT':'UNKNOWN_EXTERNAL_OUTCOME';
        this.db.prepare('UPDATE execution_tasks SET status=?,ready_at=?,finished_at=?,lease_token=NULL,lease_until=NULL,error=? WHERE task_id=?')
          .run(state,now,retry?null:now,reason,r.task_id);
        this.event(r.task_id,state,now,r.attempts,reason);
      }
      // Intelligence findings are shared across tasks. Do not run two Intelligence assignments concurrently.
      const r=this.db.prepare(`SELECT * FROM execution_tasks q WHERE q.status IN ('Received','Routed') AND q.ready_at<=?
        AND (q.worker!='Intelligence' OR NOT EXISTS(SELECT 1 FROM execution_tasks p WHERE p.worker='Intelligence' AND p.status='In Progress'))
        ORDER BY q.ready_at,q.seq LIMIT 1`).get(now);
      if(!r) return null;
      const route=this.routes.get(r.type);
      if(!route || route.worker!==r.worker || (route.sideEffectFree===true)!==(r.side_effect_free===1)) {
        this.db.prepare("UPDATE execution_tasks SET status='Needs Manual Review',finished_at=?,error='ROUTE_CHANGED' WHERE task_id=?").run(now,r.task_id);
        this.event(r.task_id,'Needs Manual Review',now,r.attempts,'ROUTE_CHANGED');
        return {skipped:true,taskId:r.task_id};
      }
      if(r.status==='Received') this.event(r.task_id,'Routed',now,r.attempts);
      const token=randomUUID();
      this.db.prepare("UPDATE execution_tasks SET status='In Progress',attempts=attempts+1,started_at=COALESCE(started_at,?),lease_token=?,lease_until=? WHERE task_id=?")
        .run(now,token,now+this.leaseMs,r.task_id);
      this.event(r.task_id,active,now,r.attempts+1);
      const input=json(r.input);
      if(r.worker==='Intelligence') {
        input.knownFindingKeys=[...new Set([...(Array.isArray(input.knownFindingKeys)?input.knownFindingKeys:[]),
          ...this.db.prepare('SELECT key FROM execution_finding_keys').all().map(x=>x.key)])];
      }
      return {taskId:r.task_id,type:r.type,input,token};
    });
  }
  heartbeat(id,token) {
    const now=this.now();
    return this.db.prepare("UPDATE execution_tasks SET lease_until=? WHERE task_id=? AND lease_token=? AND lease_until>? AND status='In Progress'")
      .run(now+this.leaseMs,id,token,now).changes===1;
  }
  finish(id,token,envelope) {
    return this.tx(()=>{
      const r=this.row(id), now=this.now();
      if(!r||r.status!==active||r.lease_token!==token||r.lease_until<=now) return {stale:true};
      const correlated=envelope?.taskId===id&&envelope?.assignmentType===r.type&&envelope?.worker===r.worker;
      const checks=Array.isArray(envelope?.verification)?envelope.verification:[];
      const verified=correlated && envelope.status==='completed' && checks.length>0 &&
        checks.every(v=>typeof v?.check==='string' && !!v.check.trim() && v.passed===true);
      const errors=Array.isArray(envelope?.errors)?envelope.errors:[];
      const transient=correlated && envelope.status==='failed' && errors.length>0 &&
        errors.every(e=>['transient','ETIMEDOUT','ECONNRESET','EAI_AGAIN','rate_limited'].includes(e?.code));
      const retry=r.side_effect_free===1 && transient && r.attempts<r.max_attempts;
      const uncertain=r.side_effect_free!==1 && !verified;
      const review=uncertain||!correlated||envelope.status==='needs_manual_review'||
        (envelope.status==='completed'&&!verified);
      const state=verified?'Completed':retry?'Routed':review?'Needs Manual Review':'Failed';
      const error=verified?null:uncertain?'UNKNOWN_EXTERNAL_OUTCOME':!correlated?'INVALID_WORKER_ENVELOPE':
        envelope.status==='completed'?'MISSING_OR_FAILED_VERIFICATION':
        transient&&!retry?'RETRY_LIMIT':clean(errors[0]?.message??envelope.manualReview?.reasons?.[0]??'WORKER_RESULT_NOT_COMPLETED');
      let stored=null;
      if(correlated) {
        try {
          stored=JSON.stringify({...envelope,errors:errors.map(x=>({code:clean(x?.code),message:clean(x?.message)}))});
          if(Buffer.byteLength(stored)>1048576) stored=null;
        } catch { stored=null; }
      }
      // Defend against treating unpersisted evidence as a verified result.
      if(verified&&!stored) {
        this.db.prepare("UPDATE execution_tasks SET status='Needs Manual Review',error='RESULT_UNPERSISTABLE',finished_at=?,lease_token=NULL,lease_until=NULL WHERE task_id=?").run(now,id);
        this.event(id,'Needs Manual Review',now,r.attempts,'RESULT_UNPERSISTABLE');
        return {stale:false,task:this.get(id)};
      }
      if(verified) {
        this.event(id,'Verified',now,r.attempts);
        if(r.worker==='Intelligence' && Array.isArray(envelope.result?.newFindingKeys)) {
          const stmt=this.db.prepare('INSERT OR IGNORE INTO execution_finding_keys VALUES (?)');
          for(const key of envelope.result.newFindingKeys) if(typeof key==='string'&&key.length<=200) stmt.run(key);
        }
      }
      this.db.prepare('UPDATE execution_tasks SET status=?,ready_at=?,finished_at=?,envelope=?,error=?,lease_token=NULL,lease_until=NULL WHERE task_id=?')
        .run(state,retry?now+this.retryBaseMs*2**(r.attempts-1):now,retry?null:now,stored,error,id);
      this.event(id,state,now,r.attempts,error);
      return {stale:false,task:this.get(id)};
    });
  }
  async runNext() {
    const c=this.claim();
    if(!c || c.skipped) return c;
    const route=this.routes.get(c.type);
    const renewal=setInterval(()=>{try { this.heartbeat(c.taskId,c.token); } catch { /* expiry is fail-closed */ }}, Math.max(25,Math.floor(this.leaseMs/3)));
    const timer = new AbortController();
    try {
      let e;
      try {
        e=await Promise.race([
          Promise.resolve().then(()=>route.execute({taskId:c.taskId,type:c.type,input:c.input})),
          delay(this.workerTimeoutMs,undefined,{signal:timer.signal}).then(()=>{
            throw Object.assign(new Error('Worker timed out'),{code:'ETIMEDOUT'});
          }),
        ]);
      } catch(error){ e={taskId:c.taskId,assignmentType:c.type,worker:route.worker,status:'failed',
        errors:[{code:error?.code??'worker_error',message:clean(error)}]}; }
      return this.finish(c.taskId,c.token,e);
    } finally { timer.abort(); clearInterval(renewal); }
  }
  async drain({limit=100}={}){
    if(!Number.isInteger(limit)||limit<1||limit>1000) throw new Error('Invalid drain limit');
    const results=[];
    for(let i=0;i<limit;i++){
      const next=await this.runNext();
      if(!next) break;
      results.push(next);
    }
    return results;
  }
  async work({limit=100, waitMs=30000}={}) {
    if(!Number.isInteger(limit)||limit<1||limit>1000 ||
       !Number.isInteger(waitMs)||waitMs<0||waitMs>300000) throw new Error('Invalid work limits');
    const deadline=Date.now()+waitMs, results=[];
    while(results.length<limit) {
      const next=await this.runNext();
      if(next) { results.push(next); continue; }
      // A retry can become due after claim() returns empty and before this read.
      // Do not exclude ready rows here, or that tick can abandon a queued retry.
      const due=this.db.prepare(`SELECT MIN(q.ready_at) AS due FROM execution_tasks q
        WHERE q.status IN ('Received','Routed') AND (q.worker!='Intelligence' OR NOT EXISTS(
          SELECT 1 FROM execution_tasks p WHERE p.worker='Intelligence' AND p.status='In Progress'))`).get().due;
      const remaining=deadline-Date.now();
      if(due===null||remaining<=0||due-this.now()>remaining) break;
      await delay(Math.max(1,due-this.now()));
    }
    return results;
  }
  projection(id) {
    const row=this.db.prepare(`SELECT q.*, MAX(e.seq) AS projection_seq,
      n.page_id AS projection_page, n.event_seq AS acknowledged_seq
      FROM execution_tasks q JOIN execution_events e ON e.task_id=q.task_id
      LEFT JOIN execution_notion_receipts n ON n.task_id=q.task_id
      WHERE q.task_id=? GROUP BY q.task_id`).get(id);
    if(!row) return null;
    const receipt=row.projection_page?{page_id:row.projection_page,event_seq:row.acknowledged_seq}:null;
    return {task:this.snapshot(row),eventSeq:row.projection_seq,receipt};
  }
  acknowledgeNotion(id,pageId,eventSeq) {
    if(typeof pageId!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(pageId) ||
       !Number.isInteger(eventSeq)||eventSeq<1) throw new Error('Invalid Notion receipt');
    return this.tx(()=>{
      const {receipt}=this.projection(id)??{};
      if(receipt?.page_id && receipt.page_id!==pageId) throw new Error('Notion page mismatch');
      const event=this.db.prepare('SELECT 1 FROM execution_events WHERE seq=? AND task_id=?').get(eventSeq,id);
      if(!event) throw new Error('Receipt does not identify an event for this task');
      this.db.prepare(`INSERT INTO execution_notion_receipts VALUES (?,?,?,?)
        ON CONFLICT(task_id) DO UPDATE SET event_seq=excluded.event_seq,recorded_at=excluded.recorded_at
        WHERE execution_notion_receipts.event_seq<excluded.event_seq`).run(id,pageId,eventSeq,this.now());
      return this.projection(id).receipt;
    });
  }
  claimNotionCreate(id) {
    return this.db.prepare('INSERT OR IGNORE INTO execution_notion_claims VALUES (?,?)').run(id,this.now()).changes===1;
  }
}
