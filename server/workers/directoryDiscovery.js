// Finds new categories on business directories by following the "related category"
// links every category page carries, ranks them against the campaign text, and
// remembers which ones were already scraped so each run goes somewhere new.
import fs from 'fs';
import path from 'path';
import * as cheerio from 'cheerio';

const STATE_FILE = path.resolve(process.env.DIRECTORY_STATE_FILE || path.join(process.cwd(), 'data', 'directory-state.json'));
const REVISIT_MS = 14 * 24 * 3600 * 1000;
const STOP = new Set(['and', 'the', 'for', 'with', 'our', 'your', 'that', 'this', 'are', 'from', 'into', 'who', 'services', 'service', 'companies', 'company', 'business', 'businesses', 'suppliers', 'supplier']);

const stem = (w) => w.toLowerCase().replace(/(ing|es|s)$/, '');
export function tokens(text = '') {
  return [...new Set((String(text).toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w)).map(stem))];
}

// Category links on a page, same host only. Handles both directory templates.
export function extractCategories(html, pageUrl) {
  const $ = cheerio.load(html);
  const base = new URL(pageUrl);
  const found = new Map();
  $('a[href]').each((_, a) => {
    let u;
    try { u = new URL($(a).attr('href'), base); } catch { return; }
    if (u.hostname !== base.hostname) return;
    const p = u.pathname.replace(/\/$/, '');
    const isList = /^\/category\/[^/]+$/i.test(p);
    const isGhana = /^\/site\/directory\/[^/]+$/i.test(p) && !/\/(add|advanced-search)$/.test(p);
    if (!isList && !isGhana) return;
    const url = `${u.origin}${p}`;
    const label = decodeURIComponent(p.split('/').pop()).replace(/[-_]+/g, ' ');
    found.set(url.toLowerCase(), { url, label });
  });
  return [...found.values()];
}

export function rank(cats, contextText, seedLabel = '') {
  const want = new Set(tokens(contextText));
  const seed = new Set(tokens(seedLabel));
  return cats
    .map((c) => {
      const t = tokens(c.label);
      const hit = (set, w) => [...set].some((x) => x === w || (w.length >= 5 && x.length >= 5 && x.slice(0, 6) === w.slice(0, 6)));
      const score = t.reduce((n, w) => n + (hit(want, w) ? 2 : 0) + (hit(seed, w) ? 1 : 0), 0);
      return { ...c, score };
    })
    .sort((a, b) => b.score - a.score);
}

function load() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}
function save(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state));
  } catch { /* state is an optimisation, never fatal */ }
}

/**
 * Pick the next categories to scrape for one directory seed.
 * get(url) -> html string. Returns [{url,label}] (never includes a category visited in the last 14 days).
 */
export async function nextCategories({ seedUrl, context = '', limit = 3, get, now = Date.now(), stateKey }) {
  const state = load();
  const key = stateKey || new URL(seedUrl).hostname;
  const s = (state[key] ||= { known: {}, visited: {} });
  const seedLabel = decodeURIComponent(seedUrl.replace(/\/$/, '').split('/').pop()).replace(/[-_]+/g, ' ');
  s.known[seedUrl.toLowerCase()] = { url: seedUrl, label: seedLabel };

  // Grow the frontier from the seed and from the most recent visit (so hubs expand too).
  const root = /\/site\/directory\//i.test(seedUrl) ? `${new URL(seedUrl).origin}/site/directory` : null;
  const crawl = [seedUrl, ...(root ? [root] : []), ...Object.keys(s.visited).sort((a, b) => s.visited[b] - s.visited[a]).slice(0, 2)];
  for (const u of new Set(crawl)) {
    try {
      for (const c of extractCategories(await get(u), u)) s.known[c.url.toLowerCase()] = c;
    } catch { /* one dead page must not stop discovery */ }
  }

  const fresh = (c) => !s.visited[c.url.toLowerCase()] || now - s.visited[c.url.toLowerCase()] > REVISIT_MS;
  // Only categories that actually relate to the campaign; an unrelated one is wasted scraping.
  const ranked = rank(Object.values(s.known), context, seedLabel).filter((c) => c.score > 0 && fresh(c));
  const picks = ranked.slice(0, limit);
  for (const p of picks) s.visited[p.url.toLowerCase()] = now;
  save(state);
  return picks;
}

export const _STATE_FILE = STATE_FILE;
