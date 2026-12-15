import assert from 'node:assert/strict';
import test from 'node:test';
import { LeadClassifier } from '../src/workers/leadClassifier.js';

// Acceptance model only: never called by production. Only a human reviewer could
// validate provenance; a fixture never qualifies a real organization.
function reviewFixture(envelope, evidence, asOf) {
  const result = envelope?.result;
  if (envelope?.status !== 'completed' || !result?.product?.id || !result.rawLead?.fields?.organizationId ||
      !envelope.verification?.length || !envelope.verification.every(v => v.passed === true)) return 'hold';
  if (evidence == null) return 'program_fit_only';
  const validDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
  if (evidence.fixture !== true || evidence.origin !== 'supplied_test_evidence' || evidence.kind !== 'annual_license_request' ||
      evidence.organizationId !== result.rawLead.fields.organizationId || evidence.productId !== result.product.id ||
      ![asOf,evidence.issued,evidence.closes].every(validDate) || evidence.issued > asOf || asOf > evidence.closes) return 'hold';
  return 'synthetic_match_for_review';
}

const date='2026-12-15';
const proof={fixture:true, origin:'supplied_test_evidence', kind:'annual_license_request',
  organizationId:'org-fixture', productId:'eviction-data-suppression-kit', issued:'2026-12-14', closes:'2026-12-18'};
const classify=()=>new LeadClassifier().execute({taskId:'DOTTY-FIXTURE-QUALIFICATION-001', type:'lead', input:{fields:{
  message:'Housing case management helps renters facing barriers from old eviction records and tenant screening reports.',
  organizationId:'org-fixture',
}}});

for (const [name, evidence, expected] of [
  ['program fit without buying evidence',null,'program_fit_only'],
  ['matching and dated synthetic request',proof,'synthetic_match_for_review'],
  ['matching keywords but wrong deliverable',{...proof,kind:'screening_service_request'},'hold'],
  ['different product',{...proof,productId:'unrelated'},'hold'],
  ['different organization',{...proof,organizationId:'unrelated'},'hold'],
  ['expired request',{...proof,closes:'2026-12-14'},'hold'],
  ['nonexistent date',{...proof,issued:'2026-11-31'},'hold'],
  ['real or unmarked input',{...proof,fixture:false},'hold'],
  ['unverified provenance',{...proof,origin:'classifier_recommendation'},'hold'],
]) test(name,async()=>{
  const envelope=await classify();
  assert.equal(envelope.result.product.id,proof.productId);
  assert.equal(reviewFixture(envelope,evidence,date),expected);
});

test('unverified worker output cannot pass even with matching evidence', async()=>{
  const envelope=await classify();
  assert.equal(reviewFixture({...envelope,verification:[]},proof,date),'hold');
});
