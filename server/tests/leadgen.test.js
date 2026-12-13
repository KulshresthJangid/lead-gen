import { describe, it, expect } from 'vitest';
import { scoreLead, applyScore } from '../workers/scoring.js';
import { extractEmails, robotsAllows } from '../workers/siteEmails.js';

describe('scoreLead', () => {
  it('rates a founder with a named business email as hot', () => {
    const r = scoreLead({ job_title: 'Founder & CEO', company_name: 'Acme', company_domain: 'acme.io', email: 'priya@acme.io', source: 'hackernews_hiring' });
    expect(r.lead_quality).toBe('hot');
    expect(r.confidence_score).toBeGreaterThanOrEqual(65);
  });
  it('rates an untitled free-mail address as cold', () => {
    expect(scoreLead({ email: 'someone@gmail.com', source: 'github' }).lead_quality).toBe('cold');
  });
  it('rates a generic mailbox at a known company as warm', () => {
    expect(scoreLead({ company_name: 'Acme', company_domain: 'acme.io', email: 'info@acme.io', job_title: 'Engineer' }).lead_quality).toBe('warm');
  });
  it('does not overwrite values that already exist', () => {
    const l = applyScore({ email: 'a@b.co', lead_quality: 'hot', confidence_score: 91 });
    expect(l.confidence_score).toBe(91);
  });
});

describe('extractEmails', () => {
  const html = `<a href="mailto:Hello@acme.io?subject=hi">mail</a><p>Sales: sales@acme.io, bug@sentry.io, logo@2x.png, jane@other.com</p><script>var x="a@b.cc"</script>`;
  it('prefers addresses on the company domain and drops junk', () => {
    const out = extractEmails(html, 'acme.io');
    expect(out[0]).toBe('hello@acme.io');
    expect(out).toContain('sales@acme.io');
    expect(out.some((e) => e.includes('sentry') || e.endsWith('.png'))).toBe(false);
  });
});

describe('robotsAllows', () => {
  it('blocks a disallowed path and allows the rest', () => {
    const txt = 'User-agent: *\nDisallow: /contact\n';
    expect(robotsAllows(txt, '/contact')).toBe(false);
    expect(robotsAllows(txt, '/about')).toBe(true);
  });
  it('lets a longer Allow rule win', () => {
    expect(robotsAllows('User-agent: *\nDisallow: /team\nAllow: /team/public', '/team/public/x')).toBe(true);
  });
  it('allows everything when there is no robots.txt', () => {
    expect(robotsAllows('', '/contact')).toBe(true);
  });
});
