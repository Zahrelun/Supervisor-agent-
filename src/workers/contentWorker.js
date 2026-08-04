const FORMATS = ['youtube_script', 'podcast_outline', 'tiktok_caption', 'blog_post', 'product_description'];

/**
 * Worker 6 (optional): repurposes system outputs — real problems, real
 * solutions, real language — into content. Same voice rules as the email
 * writer: plain language, no fluff, name the real problem.
 */
export class ContentWorker {
  /**
   * Anonymizes an email draft so it can safely be used as content source
   * material (strips the recipient, keeps the problem/solution language).
   */
  anonymizeEmailDraft(emailDraft) {
    const { to: _to, ...rest } = emailDraft;
    return rest;
  }

  /**
   * @param {{ problem: string, pillar: string, link?: string }} source - typically
   *   an intelligence finding or classifier output, reduced to its problem language.
   * @param {string} format - one of FORMATS
   */
  generate(source, format) {
    if (!FORMATS.includes(format)) {
      throw new Error(`Unknown content format: ${format}. Expected one of ${FORMATS.join(', ')}`);
    }
    const link = source.link ?? 'https://unboundstatus.com';
    const problem = source.problem;

    const builders = {
      tiktok_caption: () =>
        `${capitalize(problem)} — here's what actually happened, and no, it's not your fault. ` +
        `Here's what to do. ${link}`,
      youtube_script: () =>
        [
          `Cold open: "${capitalize(problem)}."`,
          '',
          "Beat 1 — name the real problem, not the surface complaint.",
          "Beat 2 — explain why the system works this way (not your fault).",
          `Beat 3 — walk through the fix, pointing to ${link}.`,
          'Close: one clear next step, no fluff outro.',
        ].join('\n'),
      podcast_outline: () =>
        [
          `Segment: ${capitalize(problem)}`,
          '- What people think is happening vs. what actually is',
          '- The system mechanic behind it',
          `- The fix: ${link}`,
          '- Listener takeaway: one action, this week',
        ].join('\n'),
      blog_post: () =>
        [
          `# ${capitalize(problem)}`,
          '',
          "Here's what's actually happening — not the version support scripts give you.",
          '',
          `If this is you, here's the fix: ${link}`,
        ].join('\n'),
      product_description: () =>
        `Built for people dealing with: ${problem}. Plain-language steps, no jargon, no fluff. ${link}`,
    };

    return {
      format,
      pillar: source.pillar,
      body: builders[format](),
      generatedAt: new Date().toISOString(),
    };
  }

  /** Generates every format for a given source in one pass. */
  generateAll(source) {
    return FORMATS.map((format) => this.generate(source, format));
  }
}

function capitalize(text) {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export { FORMATS };
