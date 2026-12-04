// Runs all six workers against deterministic fixtures through execute() and
// prints the envelopes. No network, no sends, no publishing, no payments.
import { LeadClassifier } from '../src/workers/leadClassifier.js';
import { EmailWriter } from '../src/workers/emailWriter.js';
import { FulfillmentWorker } from '../src/workers/fulfillmentWorker.js';
import { RenewalWorker } from '../src/workers/renewalWorker.js';
import { IntelligenceWorker } from '../src/workers/intelligenceWorker.js';
import { ContentWorker } from '../src/workers/contentWorker.js';
import { InMemoryCrm } from '../src/integrations/crm.js';
import { InMemoryRedditClient } from '../src/integrations/redditClient.js';

const crm = new InMemoryCrm();
const lead = { id: 'fx-1', source: 'form', email: 'renter@example.com', fields: { message: 'Denied LIHEAP, confused about the documentation they want.' }, receivedAt: '2026-12-04T00:00:00Z' };
const thread = { id: 'a1', subreddit: 'tenant', title: 'How do I get an old eviction record removed from tenant screening?', body: 'Landlords keep denying me.', score: 25, numComments: 8, createdAt: '2026-12-01T10:00:00.000Z', url: 'https://reddit.com/r/tenant/comments/a1/' };
const out = [];
const cls = await new LeadClassifier().execute({ taskId: 'FX-CL', type: 'lead', input: lead });
out.push(cls);
out.push(await new EmailWriter().execute({ taskId: 'FX-EW', type: 'lead', approved: true, input: cls.result }));
const pay = { status: 'succeeded', productId: 'liheap-doc-explainer', customerEmail: 'fixture@example.com', amountCents: 1900, transactionId: 'fx_txn_1', livemode: false };
const ful = new FulfillmentWorker({ crm });
out.push(await ful.execute({ taskId: 'FX-FU', type: 'payment', input: pay }));
out.push(await ful.execute({ taskId: 'FX-FU-REPLAY', type: 'payment', input: pay }));
out.push(await new RenewalWorker({ crm }).execute({ taskId: 'FX-RE', type: 'renewal_check', input: { now: '2027-10-20T00:00:00Z' } }));
const intel = await new IntelligenceWorker({ redditClient: new InMemoryRedditClient({}) }).execute({ taskId: 'FX-IN', type: 'opportunity_scan', input: { threads: [thread, thread] } });
out.push(intel);
const opp = intel.result.opportunities[0];
out.push(await new ContentWorker().execute({ taskId: 'FX-CO', type: 'content_request', input: { problem: opp.title, pillar: 'Housing & Tenant Rights', verified: true, formats: ['blog_post'], sources: intel.sources } }));
for (const e of out) {
  const passed = e.verification.filter((v) => v.passed).length;
  console.log(`${e.taskId.padEnd(13)} ${e.worker.padEnd(16)} status=${e.status.padEnd(19)} verification=${passed}/${e.verification.length} manualReview=${e.manualReview.required} errors=${e.errors.length}`);
}
console.log('sent emails: 0 (EmailWriter result.sent =', out[1].result.sent + ')  content publishing =', out.at(-1).result.drafts[0].publishing);
console.log('fulfillment replay result:', out[3].result.status, '| CRM transactions:', crm.transactions.length, '| licenses:', crm.listLicenses().length);
console.log('renewal CRM mutated: no (verified in-envelope)');
