// Rule-based lead scoring. Runs in milliseconds at insert time, so every lead gets a
// quality (hot / warm / cold) and a confidence score without waiting for the LLM.
// The LLM is then used only to write outreach for the hot ones (see enrichWorker.js).

const DECISION_MAKER = /\b(founder|co-?founder|ceo|cto|coo|chief|owner|managing director|head of (eng|engineering|product|technology)|vp\b.*\b(eng|engineering|product)|director\b.*\b(eng|engineering)|engineering manager)\b/i;
const TECHNICAL = /\b(engineer|developer|architect|tech lead|lead|devops|sre|qa|product)\b/i;
const GENERIC_MAILBOX = /^(info|hello|hi|contact|support|sales|admin|office|team|mail|enquiries|enquiry|help|hr|jobs|careers)@/i;
const FREE_MAIL = /@(gmail|yahoo|outlook|hotmail|icloud|proton|protonmail|aol|rediffmail)\./i;

// Sources where the person is publicly inviting contact about work.
const SOURCE_WEIGHT = {
  hackernews_hiring: 20,
  hackernews: 5,
  github: 0,
  gitlab: 0,
  google: 0,
};

export const HOT_AT = 65;
export const WARM_AT = 40;

export function scoreLead(lead = {}) {
  const signals = [];
  let score = 20;
  const add = (n, why) => { score += n; signals.push(`${n >= 0 ? '+' : ''}${n} ${why}`); };

  const title = lead.job_title || '';
  const email = lead.email || '';

  if (DECISION_MAKER.test(title)) add(35, 'decision-maker title');
  else if (TECHNICAL.test(title)) add(10, 'technical title');

  if (lead.company_name) add(10, 'company known');
  if (lead.company_domain) add(10, 'company domain known');

  if (email) {
    if (FREE_MAIL.test(email)) add(-10, 'free-mail address');
    else if (GENERIC_MAILBOX.test(email)) add(-5, 'generic mailbox');
    else add(10, 'named business email');
  } else if (lead.phone) {
    add(0, 'phone only');
  }

  const bySource = SOURCE_WEIGHT[lead.source] ?? 0;
  if (bySource) add(bySource, `source ${lead.source}`);

  score = Math.max(0, Math.min(100, score));
  const quality = score >= HOT_AT ? 'hot' : score >= WARM_AT ? 'warm' : 'cold';
  return { lead_quality: quality, confidence_score: score, signals };
}

/** Returns the lead with quality and confidence filled in. Leaves existing AI values alone. */
export function applyScore(lead) {
  if (lead.lead_quality && lead.confidence_score) return lead;
  const { lead_quality, confidence_score } = scoreLead(lead);
  return { ...lead, lead_quality, confidence_score };
}
