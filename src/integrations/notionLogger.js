/**
 * Every worker writes to Notion — the system of record for what the workers
 * did, not the CRM (which is for managing customer relationships). This
 * module defines a small logging interface plus two implementations:
 * an in-memory one for tests/dev, and a real one that writes pages to a
 * Notion database via the REST API when NOTION_TOKEN is configured.
 */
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

/**
 * Writes each log entry as a page in a Notion database. Requires
 * NOTION_TOKEN and a databaseId per log kind (see `databaseIds`). Falls
 * back to a no-op (with a console warning) for any kind that has no
 * configured database, so partial configuration doesn't crash the system.
 */
export class NotionRestLogger {
  /**
   * @param {{ token: string, databaseIds: Record<string, string> }} config
   */
  constructor({ token, databaseIds }) {
    this.token = token;
    this.databaseIds = databaseIds ?? {};
  }

  async log(kind, payload) {
    const databaseId = this.databaseIds[kind];
    if (!databaseId) {
      console.warn(`[NotionRestLogger] no database configured for "${kind}", skipping log`);
      return null;
    }

    const response = await fetch('https://api.notion.com/v1/pages', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        parent: { database_id: databaseId },
        properties: {
          Name: {
            title: [{ text: { content: `${kind} — ${new Date().toISOString()}` } }],
          },
        },
        children: [
          {
            object: 'block',
            type: 'code',
            code: {
              language: 'json',
              rich_text: [{ text: { content: JSON.stringify(payload, null, 2).slice(0, 2000) } }],
            },
          },
        ],
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Notion log failed (${response.status}): ${body}`);
    }
    return response.json();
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
    token: env.NOTION_TOKEN,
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
