import { createServer } from 'node:http';
import { Orchestrator } from './orchestrator/orchestrator.js';
import { InMemoryCrm } from './integrations/crm.js';
import { createNotionLoggerFromEnv } from './integrations/notionLogger.js';
import { createLLMClientFromEnv } from './integrations/llmClient.js';
import { PublicRedditClient } from './integrations/redditClient.js';
import { createEmailSenderFromEnv } from './integrations/emailSender.js';

const PORT = process.env.PORT ?? 8787;

const orchestrator = new Orchestrator({
  crm: new InMemoryCrm(),
  notionLogger: createNotionLoggerFromEnv(),
  llmClient: createLLMClientFromEnv(),
  emailSender: createEmailSenderFromEnv(),
  redditClient: new PublicRedditClient(),
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
});

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/webhooks/form') {
      const rawBody = await readRawBody(req);
      const rawLead = JSON.parse(rawBody);
      const result = await orchestrator.handleLead(rawLead);
      return sendJson(res, 200, result);
    }

    if (req.method === 'POST' && req.url === '/webhooks/stripe') {
      const rawBody = await readRawBody(req);
      const signatureHeader = req.headers['stripe-signature'];
      const result = await orchestrator.handleStripeWebhook({ rawBody, signatureHeader });
      const statusCode = result.status === 'invalid_signature' ? 400 : 200;
      return sendJson(res, statusCode, result);
    }

    if (req.method === 'POST' && req.url === '/internal/renewal-sweep') {
      const result = await orchestrator.runRenewalSweep();
      return sendJson(res, 200, result);
    }

    if (req.method === 'POST' && req.url === '/internal/intelligence-scan') {
      const result = await orchestrator.runIntelligenceScan();
      return sendJson(res, 200, result);
    }

    if (req.method === 'GET' && req.url === '/health') {
      return sendJson(res, 200, { status: 'ok' });
    }

    sendJson(res, 404, { error: 'not_found' });
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: 'internal_error', message: error.message });
  }
});

if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => {
    console.log(`Supervisor agent listening on :${PORT}`);
  });
}

export { server, orchestrator };
