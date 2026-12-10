import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Supervisor } from '../src/supervisor/supervisor.js';
import { LeadClassifier } from '../src/workers/leadClassifier.js';

test('matches the LIHEAP example from the ops doc end to end', async () => {
  const supervisor = new Supervisor();
  const classifier = new LeadClassifier();

  const rawLead = {
    id: 'lead-liheap',
    source: 'form',
    email: 'renter@example.com',
    fields: { message: 'I think I was denied LIHEAP but I might be missing documentation, the utility bill maybe.' },
    receivedAt: new Date().toISOString(),
  };

  const supervisorClassification = supervisor.classify(rawLead);
  const output = await classifier.classify(supervisorClassification);

  assert.equal(output.pillar, 'Benefits & Systems Navigation');
  assert.equal(output.product.id, 'liheap-doc-explainer');
  assert.match(output.problem, /LIHEAP/);
  assert.equal(output.nextAction, 'send_email');
});

test('flags for manual review when no product can be matched', async () => {
  const supervisor = new Supervisor();
  const classifier = new LeadClassifier();

  const rawLead = {
    id: 'lead-vague',
    source: 'form',
    email: 'someone@example.com',
    fields: { message: 'I need help with something, not sure what.' },
    receivedAt: new Date().toISOString(),
  };

  const supervisorClassification = supervisor.classify(rawLead);
  const output = await classifier.classify(supervisorClassification);

  assert.equal(output.nextAction, 'flag_for_manual_review');
});

test('honors an explicit access-code request regardless of pillar match', async () => {
  const supervisor = new Supervisor();
  const classifier = new LeadClassifier();

  const rawLead = {
    id: 'lead-code',
    source: 'form',
    email: 'returning@example.com',
    fields: { message: 'lost my LIHEAP guide access code', requestAccessCode: true },
    receivedAt: new Date().toISOString(),
  };

  const supervisorClassification = supervisor.classify(rawLead);
  const output = await classifier.classify(supervisorClassification);

  assert.equal(output.nextAction, 'send_access_code');
});

test('a short product match goes to review without recommending email', async () => {
  const { result, verification } = await new LeadClassifier().execute({
    taskId: 'lead-short-fixture',
    input: { fields: { message: 'LIHEAP denied' } },
  });
  assert.equal(result.product.id, 'liheap-doc-explainer');
  assert.equal(result.uncertain, true);
  assert.equal(result.nextAction, 'flag_for_manual_review');
  assert.equal(verification.length, 3);
  assert.ok(verification.every(({ passed }) => passed));
});
