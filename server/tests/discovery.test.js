import { describe, it, expect } from 'vitest';
import { extractCategories, rank, tokens } from '../workers/directoryDiscovery.js';

describe('directoryDiscovery', () => {
  it('extracts category links for both templates, same host only', () => {
    const html = `<a href="/category/abattoirs">a</a><a href="/category/agricultural-chemicals/">b</a>
      <a href="https://other.com/category/x">c</a><a href="/site/directory/add">d</a><a href="/site/directory/agriculture">e</a><a href="/about">f</a>`;
    const urls = extractCategories(html, 'https://www.example.com/category/seed').map((c) => c.url);
    expect(urls).toContain('https://www.example.com/category/abattoirs');
    expect(urls).toContain('https://www.example.com/category/agricultural-chemicals');
    expect(urls).toContain('https://www.example.com/site/directory/agriculture');
    expect(urls.some((u) => u.includes('other.com') || u.endsWith('/add'))).toBe(false);
  });

  it('ranks categories that match the campaign text first', () => {
    const cats = [{ url: 'u1', label: 'lawyers' }, { url: 'u2', label: 'agricultural chemicals' }];
    const r = rank(cats, 'we sell farm and agricultural equipment', 'agricultural equipment');
    expect(r[0].url).toBe('u2');
  });

  it('tokenises with light stemming', () => {
    expect(tokens('Tractors and Farms')).toEqual(expect.arrayContaining(['tractor', 'farm']));
  });
});
