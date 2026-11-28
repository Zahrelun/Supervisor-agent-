import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryRedditClient } from '../src/integrations/redditClient.js';
import { IntelligenceWorker } from '../src/workers/intelligenceWorker.js';

test('surfaces a product gap for a problem with no matching tool, recommending a build', async () => {
  const threads = Array.from({ length: 12 }, (_, i) => ({
    subreddit: 'legaladvice',
    id: `t${i}`,
    title: 'My bank reversed my rent payment claiming fraud detection, now facing eviction',
    body: 'furious and scared, this is unacceptable',
    url: `https://reddit.com/t${i}`,
  }));

  const redditClient = new InMemoryRedditClient({ legaladvice: threads });
  const worker = new IntelligenceWorker({ redditClient });

  const findings = await worker.run();
  const bankFinding = findings.find((f) => f.problem.includes('Banks reversing payments'));

  assert.ok(bankFinding);
  assert.equal(bankFinding.pillar, 'Legal & Financial Defense');
  assert.equal(bankFinding.frequency, 12);
  assert.equal(bankFinding.productGap, 'no');
  assert.equal(bankFinding.recommendedAction, 'build_new_tool');
  assert.equal(bankFinding.sentiment, 'angry');
});

test('computes trend against a previous week frequency', async () => {
  const threads = Array.from({ length: 3 }, (_, i) => ({
    subreddit: 'foodstamps',
    id: `s${i}`,
    title: 'LIHEAP denied me over documentation again',
    body: '',
    url: `https://reddit.com/s${i}`,
  }));
  const redditClient = new InMemoryRedditClient({ foodstamps: threads });
  const worker = new IntelligenceWorker({ redditClient });

  const findings = await worker.run({ previousFrequencies: { 'liheap-doc-denial': 6 } });
  const liheapFinding = findings.find((f) => f.pillar === 'Benefits & Systems Navigation');

  assert.equal(liheapFinding.previousFrequency, 6);
  assert.equal(liheapFinding.trend, 'down');
  assert.equal(liheapFinding.productGap, 'yes');
});

test('skips problem signatures with zero matching threads', async () => {
  const redditClient = new InMemoryRedditClient({});
  const worker = new IntelligenceWorker({ redditClient });
  const findings = await worker.run();
  assert.equal(findings.length, 0);
});
