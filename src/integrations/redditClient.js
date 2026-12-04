/**
 * Reddit source for the intelligence worker. The in-memory client is a
 * seedable fixture for tests/dev; the public client reads the read-only
 * `.json` endpoints Reddit exposes (no auth required, subject to rate
 * limits) for lightweight scanning.
 */
export class InMemoryRedditClient {
  constructor(threadsBySubreddit = {}) {
    this.threadsBySubreddit = threadsBySubreddit;
  }

  async scan(subreddits) {
    return subreddits.flatMap((sub) => this.threadsBySubreddit[sub] ?? []);
  }
}

export class PublicRedditClient {
  constructor({ userAgent = 'unbound-status-intelligence-worker/1.0', limit = 25 } = {}) {
    this.userAgent = userAgent;
    this.limit = limit;
  }

  async scan(subreddits) {
    const results = await Promise.all(subreddits.map((sub) => this.scanOne(sub)));
    return results.flat();
  }

  async scanOne(subreddit) {
    const url = `https://www.reddit.com/r/${subreddit}/top.json?t=week&limit=${this.limit}`;
    const response = await fetch(url, { headers: { 'User-Agent': this.userAgent } });
    if (!response.ok) {
      throw new Error(`Reddit scan failed for r/${subreddit} (${response.status})`);
    }
    const body = await response.json();
    return (body?.data?.children ?? []).map((child) => ({
      subreddit,
      id: child.data.id,
      title: child.data.title,
      body: child.data.selftext ?? '',
      createdAt: child.data.created_utc ? new Date(child.data.created_utc * 1000).toISOString() : null,
      score: child.data.score ?? 0,
      numComments: child.data.num_comments ?? 0,
      url: `https://reddit.com${child.data.permalink}`,
    }));
  }
}
