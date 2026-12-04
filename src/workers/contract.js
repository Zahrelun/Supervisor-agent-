/**
 * Shared worker communication contract (Step 3 of the worker assignment).
 *
 * Every worker exposes `execute(assignment)` and returns the same envelope.
 * This module is deliberately NOT a task store: persistence, duplicate
 * prevention, retries and Notion/Make logging belong to the persistent
 * execution layer (Dotty). That layer can call `worker.execute(assignment)`
 * and store the returned envelope as-is.
 *
 * @typedef {Object} Assignment
 * @property {string} taskId           - REQUIRED, stable, assigned by the persistent execution layer; reused unchanged on retries and replays
 * @property {string} type              - Notion "Assignment Type" value (lead, payment, ...)
 * @property {Object} [input]           - worker-specific input
 * @property {boolean} [approved]       - owner/supervisor approval where a worker requires it
 *
 * @typedef {Object} WorkerResult
 * @property {string} taskId
 * @property {string} assignmentType
 * @property {string} worker            - Notion "Worker" value
 * @property {'completed'|'needs_manual_review'|'rejected'|'failed'} status
 * @property {*} result
 * @property {{check:string, passed:boolean, detail?:string}[]} verification
 * @property {{url:string, title?:string, retrievedAt?:string}[]} sources
 * @property {{code:string, message:string}[]} errors
 * @property {{required:boolean, reasons:string[]}} manualReview
 * @property {{startedAt:string, finishedAt:string}} timestamps
 */

export const WORKER_IDS = Object.freeze({
  LEAD_CLASSIFIER: 'Lead Classifier',
  EMAIL_WRITER: 'Email Writer',
  FULFILLMENT: 'Fulfillment',
  RENEWAL: 'Renewal',
  INTELLIGENCE: 'Intelligence',
  CONTENT: 'Content',
});

/** Strips anything credential-shaped and caps length so errors are safe to persist. */
export function sanitizeError(error) {
  const raw = String(error?.message ?? error ?? 'unknown error');
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\b(sk|rk|pk|whsec|secret|ntn|re)_[A-Za-z0-9_]{8,}/g, '[redacted]')
    .replace(/([?&](?:key|token|api_key|secret)=)[^&\s]+/gi, '$1[redacted]')
    .slice(0, 300);
}

/**
 * Runs `fn(input)` for a worker and wraps the outcome in the standard envelope.
 *
 * `fn` returns `{ result, sources?, manualReview?: string[] }`.
 * `verify(result, input)` returns evidence entries. Status is `completed`
 * only if there is at least one verification check and every one passes — a worker that ran without
 * throwing but produced unverifiable output is sent to manual review.
 * `precheck(assignment)` may return `{status:'rejected'|'needs_manual_review', reasons}`
 * to refuse before any work is done.
 */
export async function executeWorker({ worker, assignment, fn, verify, precheck }) {
  const startedAt = new Date().toISOString();
  const taskId = typeof assignment?.taskId === 'string' && assignment.taskId.trim() ? assignment.taskId : null;
  const base = {
    taskId,
    assignmentType: assignment?.type ?? 'unknown',
    worker,
    result: null,
    verification: [],
    sources: [],
    errors: [],
    manualReview: { required: false, reasons: [] },
  };
  const finish = (patch) => ({ ...base, ...patch, timestamps: { startedAt, finishedAt: new Date().toISOString() } });

  // No replacement IDs, ever: a missing ID is refused before any work or side effect.
  if (!taskId) {
    return finish({
      status: 'rejected',
      errors: [{ code: 'missing_task_id', message: 'assignment.taskId is required and must be supplied by the caller' }],
      manualReview: { required: false, reasons: [] },
    });
  }

  try {
    if (precheck) {
      const refusal = precheck(assignment);
      if (refusal) {
        return finish({
          status: refusal.status,
          errors: refusal.status === 'rejected' ? refusal.reasons.map((r) => ({ code: 'precondition_failed', message: r })) : [],
          manualReview: { required: refusal.status === 'needs_manual_review', reasons: refusal.reasons },
        });
      }
    }

    const out = await fn(assignment.input ?? {}, assignment);
    const verification = verify ? verify(out.result, assignment.input ?? {}) : [];
    const failed = verification.filter((v) => !v.passed);
    const reasons = [...(out.manualReview ?? []), ...failed.map((v) => `verification failed: ${v.check}`)];
    if (verification.length === 0) reasons.push('no verification evidence produced');

    return finish({
      status: reasons.length ? 'needs_manual_review' : 'completed',
      result: out.result,
      verification,
      sources: out.sources ?? [],
      manualReview: { required: reasons.length > 0, reasons },
    });
  } catch (error) {
    return finish({
      status: 'failed',
      errors: [{ code: error?.code ?? 'worker_error', message: sanitizeError(error) }],
      manualReview: { required: true, reasons: ['worker threw an error'] },
    });
  }
}
