/**
 * Connector-neutral journal adapter. It does not use credentials, issue task
 * IDs, or send worker payloads. The caller must deliver snapshots in order
 * for each task, and implement the durable create claim in its own store.
 */
import { dispatchNotionSnapshot } from '../tasks/controlledDelivery.js';

const statuses = new Set(['Received', 'Routed', 'In Progress', 'Verified', 'Completed', 'Failed', 'Needs Manual Review']);
const types = new Set(['lead', 'payment', 'renewal_check', 'opportunity_scan', 'problem_scan', 'content_request', 'controlled_failure_test']);
const workers = new Set(['Supervisor', 'Lead Classifier', 'Email Writer', 'Fulfillment', 'Renewal', 'Intelligence', 'Content']);
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9:_.-]{0,119}$/;
const pagePattern = /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const statusErrors = new Set(['Failed', 'Needs Manual Review']);
const knownErrors = new Set([
  'missing_task_id', 'precondition_failed', 'worker_error', 'worker_contract_violation',
  'uncertain_external_outcome', 'attempts_exhausted', 'lease_expired', 'verification_failed',
  'WORKER_ERROR', 'WORKER_CONTRACT_VIOLATION', 'UNCERTAIN_EXTERNAL_OUTCOME', 'ATTEMPTS_EXHAUSTED',
]);

function requiredId(value, label) {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new TypeError(`Invalid ${label}.`);
  return value;
}
function date(value, label) {
  if (value == null) return null;
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
      !Number.isFinite(Date.parse(value))) throw new TypeError(`Invalid ${label} timestamp.`);
  return new Date(value).toISOString();
}
function errorSummary(snapshot) {
  const value = Array.isArray(snapshot.error) ? snapshot.error[0] : snapshot.error;
  // Messages and labels may contain PII or secrets; keep a known error code
  // only. Write detailed evidence to the protected execution ledger instead.
  const code = typeof value === 'string' ? value : value?.code;
  if (knownErrors.has(code)) return code;
  if (snapshot.status === 'Needs Manual Review') return 'Operator reconciliation required; see protected task evidence.';
  if (snapshot.status === 'Failed' || value != null) return 'Task failed; see protected task evidence.';
  return '';
}

export function toNotionTaskProperties(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') throw new TypeError('Expected a task snapshot.');
  const { type, status, attempts, testRun } = snapshot;
  const worker = snapshot.worker ?? 'Supervisor';
  if (!types.has(type) || !workers.has(worker) || !statuses.has(status)) throw new TypeError('Invalid Task Log enum.');
  if (!Number.isSafeInteger(attempts) || attempts < 0 || typeof testRun !== 'boolean') {
    throw new TypeError('Invalid Task Log attempts or test-mode flag.');
  }
  const key = requiredId(snapshot.idempotencyKey, 'idempotency key');
  const taskId = requiredId(snapshot.taskId, 'task ID');
  const evidence = Array.isArray(snapshot.verification) ? snapshot.verification : [];
  const sources = Array.isArray(snapshot.sources) ? snapshot.sources : [];
  const passed = evidence.filter(item => item?.passed === true).length;
  const started = date(snapshot.startedAt, 'start');
  const finished = date(snapshot.finishedAt, 'finish');
  if (started && finished && finished < started) throw new TypeError('Finish precedes start.');
  const properties = {
    Task: `${testRun ? 'TEST ONLY: ' : ''}${type} ${taskId}`,
    'Task ID': taskId,
    'Idempotency Key': key,
    'Assignment Type': type,
    Worker: worker,
    Status: status,
    Attempts: attempts,
    'Test Run': testRun ? '__YES__' : '__NO__',
    Error: statusErrors.has(status) ? errorSummary(snapshot) : '',
    'Result Summary': `${status}. ${passed}/${evidence.length} verification checks passed; ${sources.length} source(s) recorded.`,
  };
  // Omission never erases an already verified execution ID or timestamp.
  if (snapshot.makeExecutionId != null) properties['Make Execution ID'] = requiredId(snapshot.makeExecutionId, 'Make execution ID');
  if (started) {
    properties['date:Started:start'] = started;
    properties['date:Started:is_datetime'] = 1;
  }
  if (finished) {
    properties['date:Finished:start'] = finished;
    properties['date:Finished:is_datetime'] = 1;
  }
  return properties;
}

const held = reason => ({ state: 'needs_manual_review', reason });
async function lookupExact(transport, taskId) {
  let found;
  try { found = await transport.findByTaskId(taskId); }
  catch { return { reason: 'lookup_unavailable' }; }
  if (found?.complete !== true || !Array.isArray(found.pages)) return { reason: 'lookup_incomplete' };
  if (found.pages.length > 1) return { reason: 'duplicate_task_pages' };
  if (found.pages.length === 0) return { pageId: null };
  const { id, taskId: remoteTaskId } = found.pages[0] ?? {};
  if (remoteTaskId !== taskId || typeof id !== 'string' || !pagePattern.test(id)) {
    return { reason: 'page_not_confirmed' };
  }
  return { pageId: id };
}
async function updateExact(transport, pageId, properties, guard) {
  const { Task: _createdTitle, ...update } = properties;
  const dispatch = await dispatchNotionSnapshot({ ...guard, operation: 'update', pageId },
    () => transport.updatePage(pageId, update));
  if (!dispatch.allowed) return held(dispatch.reason === 'JOURNAL_WRITE_UNCONFIRMED'
    ? 'update_unconfirmed' : dispatch.reason);
  return { state: 'updated', pageId };
}

/**
 * Transport:
 * - findByTaskId(id): exact lookup with all matches, returning
 *   { complete:true, pages:[{id, taskId}] }. It must attest completeness.
 * - updatePage(id, properties): writes an exact page or throws.
 * - claimCreate(id): atomically persists a one-shot create permission.
 *   A prior/uncertain claim must return false, including after restart.
 * - createPage(properties): returns {id} once the create is acknowledged.
 * An uncertain creation is never automatically repeated. A later attempt may
 * reconcile against one visible exact row and update that same page.
 */
export async function writeNotionTaskSnapshot(snapshot, transport, { controlPath, dbPath, eventSeq } = {}) {
  const properties = toNotionTaskProperties(snapshot);
  if (snapshot.testRun !== true) return held('TEST_MODE_REQUIRED');
  const taskId = properties['Task ID'];
  const guard = { controlPath, dbPath, eventSeq, taskId, key: snapshot.idempotencyKey, testRun: snapshot.testRun };
  const first = await lookupExact(transport, taskId);
  if (first.reason) return held(first.reason);
  if (first.pageId) return updateExact(transport, first.pageId, properties, guard);
  if (typeof transport.claimCreate !== 'function' || typeof transport.createPage !== 'function') {
    return held('create_not_authorized');
  }
  let claim;
  try { claim = await transport.claimCreate(taskId); }
  catch { return held('create_claim_unavailable'); }
  if (claim !== true) return held('prior_create_requires_reconciliation');
  // Recheck when holding the local one-shot claim. This does not promise
  // uniqueness against outside writers that bypass this journal.
  const confirmed = await lookupExact(transport, taskId);
  if (confirmed.reason) return held(confirmed.reason);
  if (confirmed.pageId) return updateExact(transport, confirmed.pageId, properties, guard);
  const dispatch = await dispatchNotionSnapshot({ ...guard, operation: 'create' },
    () => transport.createPage(properties));
  if (!dispatch.allowed) return held(dispatch.reason === 'JOURNAL_WRITE_UNCONFIRMED'
    ? 'create_unconfirmed' : dispatch.reason);
  const page = dispatch.value;
  if (typeof page?.id !== 'string' || !pagePattern.test(page.id)) return held('create_unconfirmed');
  return { state: 'created', pageId: page.id };
}
