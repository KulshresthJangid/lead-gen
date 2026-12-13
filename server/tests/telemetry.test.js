import { describe, it, expect, beforeEach } from 'vitest';
import * as t from '../utils/pipelineTelemetry.js';

describe('pipelineTelemetry', () => {
  beforeEach(() => t._reset());

  it('tracks a run and reports healthy', () => {
    t.startRun('a', 'c1', 'r1');
    t.setStage('a', 'c1', 'scraping');
    t.sourceResult('a', 'c1', { name: 'GitHub', found: 5, ms: 1200 });
    const [r] = t.snapshot('a');
    expect(r.stage).toBe('scraping');
    expect(r.health).toBe('healthy');
    expect(r.sources[0].found).toBe(5);
  });

  it('flags slow and stalled by silence', () => {
    const r = t.startRun('a', 'c1');
    expect(t.health(r, r.lastActivityAt + 100_000)).toBe('slow');
    expect(t.health(r, r.lastActivityAt + 400_000)).toBe('stalled');
  });

  it('is idle once finished and isolates tenants', () => {
    t.startRun('a', 'c1');
    t.startRun('b', 'c9');
    t.finish('a', 'c1');
    expect(t.snapshot('a')[0].health).toBe('idle');
    expect(t.snapshot('b')).toHaveLength(1);
  });

  it('caps the event buffer', () => {
    t.startRun('a', 'c1');
    for (let i = 0; i < 200; i++) t.log('a', 'c1', `e${i}`);
    expect(t.get('a', 'c1').events.length).toBe(80);
  });

  it('tracks enrichment separately from scraping for the same campaign', () => {
    t.startRun('a', 'c1');
    t.startRun('a', t.enrichKey('c1'));
    const kinds = t.snapshot('a').map((r) => [r.kind, r.campaignId]).sort();
    expect(kinds).toEqual([['enrich', 'c1'], ['scrape', 'c1']]);
    t.finish('a', t.enrichKey('c1'));
    expect(t.snapshot('a').find((r) => r.kind === 'scrape').health).toBe('healthy');
  });
});
