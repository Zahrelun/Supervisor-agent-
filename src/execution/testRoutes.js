import { WORKER_IDS } from '../workers/contract.js';
import { LeadClassifier } from '../workers/leadClassifier.js';
import { RenewalWorker } from '../workers/renewalWorker.js';
import { IntelligenceWorker } from '../workers/intelligenceWorker.js';
import { ContentWorker } from '../workers/contentWorker.js';
import { InMemoryCrm } from '../integrations/crm.js';

/** Approved test-only routes. No outbound client, write-capable CRM worker, or publishing/email route. */
export function testRoutes() {
  const lead=new LeadClassifier();
  const renewal=new RenewalWorker({crm:new InMemoryCrm()});
  const intelligence=new IntelligenceWorker({researchClient:{search:async()=>{ throw new Error('External research disabled in test mode'); }}});
  const content=new ContentWorker();
  const entry=(worker,fn)=>({worker,sideEffectFree:true,execute:fn});
  const scan=(type)=>entry(WORKER_IDS.INTELLIGENCE,a=>intelligence.execute({
    ...a,input:{...a.input,threads:Array.isArray(a.input.threads)?a.input.threads:[],mode:type}
  }));
  return {
    lead:entry(WORKER_IDS.LEAD_CLASSIFIER,a=>lead.execute(a)),
    renewal_check:entry(WORKER_IDS.RENEWAL,a=>renewal.execute(a)),
    opportunity_scan:scan('opportunity'),
    problem_scan:scan('problem'),
    content_request:entry(WORKER_IDS.CONTENT,a=>content.execute(a)),
  };
}
