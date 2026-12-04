import { isSafeResearchUrl } from '../security/researchUrl.js';
import { executeWorker, WORKER_IDS } from './contract.js';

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

    const sources = (source.sources ?? []).filter((s) => s?.url);
    const attribution = sources.length
      ? '\n\nSources:\n' + sources.map((s) => `- ${s.title ?? s.url} (${s.url})`).join('\n')
      : '';

    return {
      format,
      pillar: source.pillar,
      body: builders[format]() + attribution,
      sources,
      // Owner-review only: this worker never publishes anything.
      status: 'draft_for_owner_review',
      publishing: 'disabled',
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Standard assignment entry point. input: { problem, pillar, link?, sources[], verified, formats? }.
   * Only verified research with at least one source link becomes content.
   */
  execute(assignment) {
    return executeWorker({
      worker: WORKER_IDS.CONTENT,
      assignment,
      precheck: (a) => {
        const i = a.input;
        if (!i?.problem) return { status: 'rejected', reasons: ['input.problem is required'] };
        if (i.verified !== true) return { status: 'needs_manual_review', reasons: ['research is not marked verified'] };
        if (!Array.isArray(i.sources) || !i.sources.length || !i.sources.every((s) => isSafeResearchUrl(s?.url))) {
          return { status: 'needs_manual_review', reasons: ['valid HTTPS source links are required'] };
        }
        if (i.link !== undefined && !isSafeResearchUrl(i.link)) {
          return { status: 'needs_manual_review', reasons: ['the reference link must use HTTPS'] };
        }
        if (i.formats !== undefined && (!Array.isArray(i.formats) || !i.formats.length ||
            !i.formats.every((format) => FORMATS.includes(format)))) {
          return { status: 'rejected', reasons: ['at least one supported format is required'] };
        }
        return null;
      },
      fn: async (input) => {
        const formats = input.formats ?? FORMATS;
        return { result: { drafts: formats.map((f) => this.generate(input, f)) }, sources: input.sources };
      },
      verify: (r, input) => [
        { check: 'every draft is owner-review only', passed: r.drafts.every((d) => d.status === 'draft_for_owner_review' && d.publishing === 'disabled') },
        { check: 'every draft cites every source url', passed: r.drafts.every((d) => input.sources.every((s) => d.body.includes(s.url))) },
        { check: 'one draft per requested format', passed: r.drafts.length === (input.formats ?? FORMATS).length },
      ],
    });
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
