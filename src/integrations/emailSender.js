/**
 * Sends the emails the Email Writer drafts. Only invoked when a draft's
 * mode is 'auto_send' — 'draft' mode emails are logged to Notion for
 * review and never passed here.
 */

/** Default: doesn't send, just warns. Safe fallback when no provider is configured. */
export class LoggingEmailSender {
  async send(draft) {
    console.warn(`[LoggingEmailSender] no email provider configured, not sending to ${draft.to}: "${draft.subject}"`);
    return { status: 'skipped', reason: 'no_provider_configured' };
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
    this.apiKey = apiKey;
    this.fromEmail = fromEmail;
  }

  async send(draft) {
    if (!draft.to) {
      return { status: 'skipped', reason: 'no_recipient_email' };
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildResendPayload(draft, this.fromEmail)),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Resend send failed (${response.status}): ${body}`);
    }

    const data = await response.json();
    return { status: 'sent', id: data.id };
  }
}

export function createEmailSenderFromEnv(env = process.env) {
  if (!env.RESEND_API_KEY) return new LoggingEmailSender();
  return new ResendEmailSender({
    apiKey: env.RESEND_API_KEY,
    fromEmail: env.RESEND_FROM_EMAIL ?? 'Unbound Status <updates@unboundstatus.com>',
  });
}
