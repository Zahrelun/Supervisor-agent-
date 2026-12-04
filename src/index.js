import { createServer } from 'node:http';
import { Orchestrator } from './orchestrator/orchestrator.js';
import { InMemoryCrm } from './integrations/crm.js';
import { InMemoryNotionLogger } from './integrations/notionLogger.js';
import { InMemoryRedditClient } from './integrations/redditClient.js';
import { RequestError, parseJson, readJsonBytes, requireBearer, validateLead } from './security/httpInput.js';

function sendJson(res, statusCode, body, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function createRuntime(env) {
  // The HTTP service runs in isolation until approved, durable execution is integrated.
  return new Orchestrator({
    crm: new InMemoryCrm(),
    notionLogger: new InMemoryNotionLogger(),
    redditClient: new InMemoryRedditClient(),
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
  });
}

export function createSupervisorServer({ env = process.env, runtime = createRuntime(env) } = {}) {
  return createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/health') {
        return sendJson(res, 200, { status: 'ok' });
      }

      if (req.method === 'POST' && req.url === '/webhooks/form') {
        requireBearer(req, env.SUPERVISOR_FORM_TOKEN);
        const lead = validateLead(parseJson(await readJsonBytes(req)));
        const result = await runtime.handleLead(lead);
        return sendJson(res, 200, { status: result.status });
      }

      if (req.method === 'POST' && req.url === '/webhooks/stripe') {
        if (!runtime.stripeWebhookSecret?.trim()) {
          throw new RequestError(503, 'stripe_unavailable');
        }
        const rawBody = await readJsonBytes(req);
        const result = await runtime.handleStripeWebhook({
          rawBody,
          signatureHeader: req.headers['stripe-signature'],
        });
        const codes = { invalid_signature: 400, invalid_payload: 400, live_event_blocked: 403 };
        return sendJson(res, codes[result.status] ?? 200, { status: result.status });
      }

      if (req.method === 'POST' &&
          ['/internal/renewal-sweep', '/internal/intelligence-scan'].includes(req.url)) {
        requireBearer(req, env.SUPERVISOR_INTERNAL_TOKEN);
        if (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) {
          throw new RequestError(400, 'unexpected_body');
        }
        if (req.url === '/internal/renewal-sweep') {
          const result = await runtime.runRenewalSweep();
          return sendJson(res, 200, {
            thirtyDayNotices: result.thirtyDayNotices.length,
            finalNotices: result.finalNotices.length,
            archived: result.archived.length,
          });
        }
        const findings = await runtime.runIntelligenceScan();
        return sendJson(res, 200, findings);
      }

      sendJson(res, 404, { error: 'not_found' }, { Connection: 'close' });
    } catch (error) {
      if (error instanceof RequestError) {
        const headers = error.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {};
        return sendJson(res, error.status, { error: error.message }, { ...headers, Connection: 'close' });
      }
      console.error('Supervisor request failed');
      sendJson(res, 500, { error: 'internal_error' }, { Connection: 'close' });
    }
  });
}

const orchestrator = createRuntime(process.env);
const server = createSupervisorServer({ runtime: orchestrator });
const PORT = Number(process.env.PORT ?? 8787);

if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, '127.0.0.1', () => {
    console.log('Supervisor agent listening on loopback');
  });
}

export { server, orchestrator };
