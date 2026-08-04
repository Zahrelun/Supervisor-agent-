import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryEmailSender, LoggingEmailSender, buildResendPayload, ResendEmailSender } from '../src/integrations/emailSender.js';

const draft = {
  to: 'renter@example.com',
  subject: "Your LIHEAP application isn't dead",
  body: "Here's what's actually happening.",
};

test('InMemoryEmailSender records sends for inspection in tests', async () => {
  const sender = new InMemoryEmailSender();
  const result = await sender.send(draft);
  assert.equal(result.status, 'sent');
  assert.equal(sender.sent.length, 1);
  assert.equal(sender.sent[0].to, 'renter@example.com');
});

test('LoggingEmailSender never sends, just reports skipped', async () => {
  const sender = new LoggingEmailSender();
  const result = await sender.send(draft);
  assert.equal(result.status, 'skipped');
});

test('buildResendPayload maps a draft to the Resend API shape', () => {
  const payload = buildResendPayload(draft, 'Unbound Status <updates@unboundstatus.com>');
  assert.deepEqual(payload, {
    from: 'Unbound Status <updates@unboundstatus.com>',
    to: ['renter@example.com'],
    subject: draft.subject,
    text: draft.body,
  });
});

test('ResendEmailSender requires an apiKey and fromEmail to construct', () => {
  assert.throws(() => new ResendEmailSender({ fromEmail: 'x@example.com' }));
  assert.throws(() => new ResendEmailSender({ apiKey: 'k' }));
});

test('ResendEmailSender skips sends with no recipient rather than calling the API', async () => {
  const sender = new ResendEmailSender({ apiKey: 'k', fromEmail: 'x@example.com' });
  const result = await sender.send({ ...draft, to: null });
  assert.equal(result.status, 'skipped');
  assert.equal(result.reason, 'no_recipient_email');
});
