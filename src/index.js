import { createServer } from 'node:http';
import { Orchestrator } from './orchestrator/orchestrator.js';
import { InMemoryCrm } from './integrations/crm.js';
import { InMemoryNotionLogger } from './integrations/notionLogger.js';
import { createResearchClientFromEnv, ResearchClient } from './integrations/research/researchClient.js';
import { RequestError, parseJson, readJsonBytes, requireBearer, validateLead, isRecord } from './security/httpInput.js';

import { createControlledQueue } from './tasks/controlledQueue.js';
import { fixtureModes, isFixtureKey } from './tasks/controlledAssignment.js';

const CONTROLLED_PATH = '/internal/controlled-assignments';

function controlledBatch(body) {
  if (!isRecord(body) || body.testRun !== true ||
      Object.keys(body).some((key) => !['testRun', 'assignments'].includes(key)) ||
      !Array.isArray(body.assignments) || body.assignments.length < 1 || body.assignments.length > 20) {
    throw new RequestError(400, 'invalid_fixture_batch');
  }
  return body.assignments.map((item) => {
    if (!isRecord(item) || !isFixtureKey(item.key) ||
        Object.keys(item).some((key) => !['key', 'mode'].includes(key)) ||
        (item.mode !== undefined && !fixtureModes.has(item.mode))) {
      throw new RequestError(400, 'invalid_fixture_batch');
    }
    return { key: item.key, mode: item.mode ?? 'success' };
  });
}

function sendJson(res, statusCode, body, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

export function createRuntime(env, { fetchImpl } = {}) {
  // Outbound public research requires an explicit runtime opt-in.
  return new Orchestrator({
    crm: new InMemoryCrm(),
    notionLogger: new InMemoryNotionLogger(),
    researchClient: env.SUPERVISOR_RESEARCH_MODE === 'public'
      ? createResearchClientFromEnv({}, { fetchImpl })
      : new ResearchClient({ adapters: [{ name: 'fixture', search: async () => ({ items: [] }) }] }),
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
  });
}

export function createSupervisorServer({ env = process.env, runtime = createRuntime(env) } = {}) {
  const queue = createControlledQueue(env.SUPERVISOR_FIXTURE_DB_PATH);
  const httpServer = createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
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

      if (req.method === 'POST' && req.url === CONTROLLED_PATH) {
        requireBearer(req, env.SUPERVISOR_INTERNAL_TOKEN);
        if (!queue) throw new RequestError(503, 'fixture_queue_unavailable');
        const items = controlledBatch(parseJson(await readJsonBytes(req)));
        const receipts = queue.enqueue(items);
        if (!receipts) throw new RequestError(409, 'fixture_key_conflict');
        return sendJson(res, 202, { receipts });
      }

      if (req.method === 'GET' && req.url?.startsWith(CONTROLLED_PATH + '/')) {
        requireBearer(req, env.SUPERVISOR_INTERNAL_TOKEN);
        if (!queue) throw new RequestError(503, 'fixture_queue_unavailable');
        const key = req.url.slice(CONTROLLED_PATH.length + 1);
        if (!isFixtureKey(key)) throw new RequestError(400, 'invalid_fixture_key');
        const status = queue.status(key);
        return status ? sendJson(res, 200, status) : sendJson(res, 404, { error: 'not_found' });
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
        const scan = await runtime.runIntelligenceScan();
        const status = scan.status === 'all_sources_failed' ? 503 : 200;
        return sendJson(res, status, {
          status: scan.status,
          count: scan.count,
          sources: scan.sources,
        });
      }

      sendJson(res, 404, { error: 'not_found' }, { Connection: 'close' });
    } catch (error) {
      if (error instanceof RequestError) {
        const headers = error.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {};
        return sendJson(res, error.status, { error: error.message }, { ...headers, Connection: 'close' });
      }
      if (req.url?.startsWith(CONTROLLED_PATH) && error?.code === 'ERR_SQLITE_ERROR') {
        return sendJson(res, 503, { error: 'fixture_queue_unavailable' }, { Connection: 'close' });
      }
      console.error('Supervisor request failed');
      sendJson(res, 500, { error: 'internal_error' }, { Connection: 'close' });
    }
  });
  if (queue) {
    let timer;
    let unavailable = false;
    const drain = async () => {
      try {
        await queue.drain();
        unavailable = false;
      } catch {
        if (!unavailable) console.error('Supervisor fixture queue unavailable');
        unavailable = true;
      }
    };
    httpServer.on('listening', () => {
      void drain();
      timer = setInterval(drain, 250);
      timer.unref();
    });
    httpServer.on('close', () => clearInterval(timer));
  }
  return httpServer;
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
