/**
 * Shared vocabulary for the supervisor/worker system.
 *
 * @typedef {'form'|'stripe'|'tool_completion'|'schedule'|'other'} TriggerSource
 *
 * @typedef {Object} RawLead
 * @property {string} id
 * @property {TriggerSource} source
 * @property {string} [email]
 * @property {string} [name]
 * @property {Record<string, unknown>} fields
 * @property {string} receivedAt - ISO timestamp
 *
 * @typedef {'urgent'|'educational'|'reassuring'|'direct'} Tone
 *
 * @typedef {'lead_classifier'|'email_writer'|'fulfillment'|'renewal'|'intelligence'|'content'} WorkerName
 *
 * @typedef {'send_email'|'send_access_code'|'flag_for_manual_review'|'add_to_intelligence_queue'} NextAction
 *
 * @typedef {Object} SupervisorClassification
 * @property {string} pillar - one of PILLARS, or 'unclear'
 * @property {string|null} productHint - a product id, or null
 * @property {Tone} tone
 * @property {WorkerName} routeTo
 * @property {RawLead} rawLead
 * @property {string} classifiedAt - ISO timestamp
 */

export const TONES = Object.freeze(['urgent', 'educational', 'reassuring', 'direct']);

export const NEXT_ACTIONS = Object.freeze([
  'send_email',
  'send_access_code',
  'flag_for_manual_review',
  'add_to_intelligence_queue',
]);

export const WORKER_NAMES = Object.freeze([
  'lead_classifier',
  'email_writer',
  'fulfillment',
  'renewal',
  'intelligence',
  'content',
]);

/** Flattens a raw lead's free-text fields into one string for keyword/tone detection. */
export function extractLeadText(rawLead) {
  const parts = [];
  if (rawLead?.name) parts.push(rawLead.name);
  if (rawLead?.fields) {
    for (const value of Object.values(rawLead.fields)) {
      if (typeof value === 'string') parts.push(value);
    }
  }
  return parts.join(' \n ');
}

const URGENT_SIGNALS = ['eviction notice', 'court date', 'shut off', 'tomorrow', 'today', 'immediately', 'urgent', 'emergency'];
const FEAR_SIGNALS = ['scared', 'afraid', 'losing my', 'about to lose', 'panic', 'terrified'];
const CONFUSION_SIGNALS = ['confused', "don't understand", 'not sure', 'unclear', 'what do i do'];

export function detectTone(text) {
  if (!text) return 'direct';
  const lower = text.toLowerCase();
  if (URGENT_SIGNALS.some((s) => lower.includes(s))) return 'urgent';
  if (FEAR_SIGNALS.some((s) => lower.includes(s))) return 'reassuring';
  if (CONFUSION_SIGNALS.some((s) => lower.includes(s))) return 'educational';
  return 'direct';
}
