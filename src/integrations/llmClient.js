/**
 * Optional LLM backing for workers that benefit from free-text generation
 * (naming a problem in plain language, drafting content). Every worker
 * that accepts an `llmClient` also works without one — deterministic,
 * rule-based fallbacks are the default so the system runs and tests pass
 * with zero external calls. Set ANTHROPIC_API_KEY to enable the real client.
 */
export class RuleBasedLLMClient {
  /**
   * @param {string} _prompt
   * @returns {Promise<null>} always null — callers must have a deterministic fallback
   */
  async complete(_prompt) {
    return null;
  }
}

export class AnthropicLLMClient {
  constructor({ apiKey, model = 'claude-sonnet-5', maxTokens = 512 } = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.maxTokens = maxTokens;
  }

  async complete(prompt) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: this.maxTokens,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Anthropic completion failed (${response.status}): ${body}`);
    }

    const data = await response.json();
    return data?.content?.[0]?.text ?? null;
  }
}

export function createLLMClientFromEnv(env = process.env) {
  if (!env.ANTHROPIC_API_KEY) return new RuleBasedLLMClient();
  return new AnthropicLLMClient({ apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL });
}
