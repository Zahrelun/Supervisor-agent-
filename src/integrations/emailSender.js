/** Draft-only sender used when a caller attempts delivery. */
export class LoggingEmailSender {
  async send() {
    return { status: 'skipped', reason: 'draft_only_policy' };
  }
}

/** Records sends in memory instead of making network calls. For tests/dev. */
export class InMemoryEmailSender {
  constructor() {
    this.sent = [];
  }

  async send(draft) {
    const record = { ...draft, sentAt: new Date().toISOString() };
    this.sent.push(record);
    return { status: 'sent', id: `in-memory-${this.sent.length}` };
  }
}

/** Builds the Resend API request body from an email draft. Pure — easy to test without a network call. */
export function buildResendPayload(draft, fromEmail) {
  return {
    from: fromEmail,
    to: [draft.to],
    subject: draft.subject,
    text: draft.body,
  };
}

export class ResendEmailSender {
  constructor({ apiKey, fromEmail }) {
    if (!apiKey) throw new Error('ResendEmailSender requires an apiKey');
    if (!fromEmail) throw new Error('ResendEmailSender requires a fromEmail');
  }

  async send(draft) {
    if (!draft.to) {
      return { status: 'skipped', reason: 'no_recipient_email' };
    }

    return { status: 'skipped', reason: 'draft_only_policy' };
  }
}

export function createEmailSenderFromEnv() {
  return new LoggingEmailSender();
}
