// In-memory logging is the runtime default. External writes use the fenced Task Log journal.
export class InMemoryNotionLogger {
  constructor() {
    this.entries = [];
  }

  async log(kind, payload) {
    const entry = { kind, payload, loggedAt: new Date().toISOString() };
    this.entries.push(entry);
    return entry;
  }

  logLead(payload) { return this.log('lead', payload); }
  logEmail(payload) { return this.log('email', payload); }
  logFulfillment(payload) { return this.log('fulfillment', payload); }
  logRenewal(payload) { return this.log('renewal', payload); }
  logIntelligence(payload) { return this.log('intelligence', payload); }
  logContent(payload) { return this.log('content', payload); }
}

// Preserve the legacy adapter's interface for callers with old configuration.
export class NotionRestLogger {
  constructor({ databaseIds } = {}) {
    this.databaseIds = databaseIds ?? {};
  }

  async log(kind) {
    if (!this.databaseIds[kind]) return null;
    throw new Error('Legacy Notion writes are disabled. Use the fenced Task Log journal.');
  }

  logLead(payload) { return this.log('lead', payload); }
  logEmail(payload) { return this.log('email', payload); }
  logFulfillment(payload) { return this.log('fulfillment', payload); }
  logRenewal(payload) { return this.log('renewal', payload); }
  logIntelligence(payload) { return this.log('intelligence', payload); }
  logContent(payload) { return this.log('content', payload); }
}

export function createNotionLoggerFromEnv(env = process.env) {
  if (!env.NOTION_TOKEN) return new InMemoryNotionLogger();
  return new NotionRestLogger({
    databaseIds: {
      lead: env.NOTION_DB_LEADS,
      email: env.NOTION_DB_EMAILS,
      fulfillment: env.NOTION_DB_FULFILLMENT,
      renewal: env.NOTION_DB_RENEWALS,
      intelligence: env.NOTION_DB_INTELLIGENCE,
      content: env.NOTION_DB_CONTENT,
    },
  });
}
