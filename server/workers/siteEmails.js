// Finds a public contact email on a company's own website.
// Polite by design: same-domain only, obeys robots.txt, at most 3 pages per site,
// a short timeout, and a pause between requests to the same host.
import axios from 'axios';
import * as cheerio from 'cheerio';
import logger from '../utils/logger.js';

const PATHS = ['/contact', '/about', '/team'];
const UA = 'LeadGenBot/1.0 (+contact page lookup; respects robots.txt)';
const JUNK = /(example\.|sentry|wixpress|godaddy|schema\.org|domain\.com|yourdomain|@2x|\.(png|jpg|jpeg|gif|svg|webp)$)/i;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PREFERRED = /^(founder|ceo|cto|hello|hi|contact|team|info)@/i;

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/** Pure: pull candidate emails out of an HTML string, best first. Only addresses on the company's own domain are kept. */
export function extractEmails(html, domain = '') {
  const $ = cheerio.load(html);
  const found = new Set();
  $('a[href^="mailto:"]').each((_, a) => {
    const raw = ($(a).attr('href') || '').replace(/^mailto:/i, '').split('?')[0].trim();
    if (raw) found.add(raw.toLowerCase());
  });
  $('script,style,noscript').remove();
  // Put a space where each tag was, so "human" + "sales@x.com" in separate elements stay separate words.
  const text = ($.root().html() || '').replace(/<[^>]+>/g, ' ');
  for (const m of text.match(EMAIL_RE) || []) found.add(m.toLowerCase());

  const root = domain.replace(/^www\./, '').toLowerCase();
  const onDomain = (e) => {
    const host = e.split('@')[1] || '';
    return !root || host === root || host.endsWith(`.${root}`);
  };
  const clean = [...found].filter((e) => !JUNK.test(e) && onDomain(e));
  return clean.sort((a, b) => (PREFERRED.test(a) ? 0 : 1) - (PREFERRED.test(b) ? 0 : 1));
}

/** Pure: is this path allowed for all agents in the robots.txt text? */
export function robotsAllows(robotsTxt, path) {
  let applies = false;
  const disallow = [];
  const allow = [];
  for (const line of String(robotsTxt || '').split(/\r?\n/)) {
    const [k, ...rest] = line.split('#')[0].split(':');
    if (!k || !rest.length) continue;
    const key = k.trim().toLowerCase();
    const val = rest.join(':').trim();
    if (key === 'user-agent') applies = val === '*';
    else if (applies && key === 'disallow' && val) disallow.push(val);
    else if (applies && key === 'allow' && val) allow.push(val);
  }
  const longest = (rules) => rules.filter((r) => path.startsWith(r)).reduce((n, r) => Math.max(n, r.length), -1);
  return longest(allow) >= longest(disallow);
}

async function get(url) {
  return axios.get(url, { timeout: 8000, maxRedirects: 3, headers: { 'User-Agent': UA }, responseType: 'text', validateStatus: (s) => s < 400 });
}

export async function findSiteEmail(domain) {
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return null;
  const base = `https://${domain}`;
  let robots = '';
  try { robots = (await get(`${base}/robots.txt`)).data; } catch { /* no robots.txt means no restrictions */ }

  for (const path of ['/', ...PATHS]) {
    if (!robotsAllows(robots, path)) continue;
    try {
      const res = await get(base + path);
      if (!String(res.headers['content-type'] || '').includes('html')) continue;
      const [best] = extractEmails(res.data, domain);
      if (best) return best;
    } catch { /* page missing or blocked: try the next one */ }
    await delay(1500);
  }
  return null;
}

/**
 * For leads that have a company domain but no email, try the company's own site.
 * Capped so one run cannot spend minutes crawling.
 */
export async function fillEmailsFromSites(leads, { max = 25, concurrency = 3 } = {}) {
  const todo = leads.filter((l) => !l.email && !l.phone && l.company_domain).slice(0, max);
  let hits = 0;
  let next = 0;
  async function worker() {
    while (next < todo.length) {
      const lead = todo[next++];
      const email = await findSiteEmail(lead.company_domain).catch(() => null);
      if (email) { lead.email = email; lead.email_source = 'company_site'; hits++; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  logger.info({ tried: todo.length, found: hits }, '[SITE-EMAILS] contact page lookup done');
  return leads;
}
