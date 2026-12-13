// In-memory run telemetry so the UI can show what the pipeline is doing right now.
// One record per tenant:campaign. Not persisted: it describes the live process only.
import { randomUUID } from 'crypto';

const SLOW_MS = 90_000;     // no activity this long -> "slow"
const STALLED_MS = 300_000; // longer than the 120s AI timeout plus slack -> "stalled"
const MAX_EVENTS = 80;

const runs = new Map();
let io = null;

export function setIo(server) { io = server; }

const key = (t, c) => `${t}:${c}`;

// Enrichment is its own job. It is tracked under the campaign id plus this suffix.
export const ENRICH = '#enrich';
export const enrichKey = (campaignId) => `${campaignId}${ENRICH}`;

function blank(tenantId, campaignId, runId) {
  const now = Date.now();
  return {
    runId, tenantId, campaignId,
    stage: 'queued',
    startedAt: now, lastActivityAt: now, finishedAt: null,
    counters: { scraped: 0, dupes: 0, inserted: 0, enriched: 0, errors: 0 },
    sources: [],
    enrich: { total: 0, done: 0, current: null, lastCallMs: null },
    events: [],
  };
}

function emit(r) {
  io?.emit('pipeline_progress', { tenantId: r.tenantId, campaignId: r.campaignId, stage: r.stage, lastActivityAt: r.lastActivityAt });
}

export function startRun(tenantId, campaignId, runId = randomUUID()) {
  const r = blank(tenantId, campaignId, runId);
  runs.set(key(tenantId, campaignId), r);
  log(tenantId, campaignId, 'Run started');
  return r;
}

export function get(tenantId, campaignId) { return runs.get(key(tenantId, campaignId)); }

export function log(tenantId, campaignId, message, level = 'info') {
  const r = get(tenantId, campaignId);
  if (!r) return;
  r.lastActivityAt = Date.now();
  r.events.push({ at: r.lastActivityAt, level, message });
  if (r.events.length > MAX_EVENTS) r.events.shift();
  emit(r);
}

export function setStage(tenantId, campaignId, stage, message) {
  const r = get(tenantId, campaignId);
  if (!r) return;
  r.stage = stage;
  log(tenantId, campaignId, message || `Stage: ${stage}`);
}

export function count(tenantId, campaignId, patch) {
  const r = get(tenantId, campaignId);
  if (!r) return;
  Object.assign(r.counters, patch);
  r.lastActivityAt = Date.now();
  emit(r);
}

export function sourceResult(tenantId, campaignId, { name, found = 0, ms = 0, error = null }) {
  const r = get(tenantId, campaignId);
  if (!r) return;
  r.sources.push({ name, found, ms, error });
  if (error) r.counters.errors += 1;
  log(tenantId, campaignId,
    error ? `${name}: failed (${error})` : `${name}: ${found} found in ${(ms / 1000).toFixed(1)}s`,
    error ? 'warn' : 'info');
}

export function enrichProgress(tenantId, campaignId, patch) {
  const r = get(tenantId, campaignId);
  if (!r) return;
  Object.assign(r.enrich, patch);
  r.lastActivityAt = Date.now();
  emit(r);
}

export function finish(tenantId, campaignId, stage = 'idle', message = 'Run finished') {
  const r = get(tenantId, campaignId);
  if (!r) return;
  r.stage = stage;
  r.finishedAt = Date.now();
  log(tenantId, campaignId, message);
}

export function health(r, now = Date.now()) {
  if (!r || r.finishedAt || r.stage === 'idle') return 'idle';
  const quiet = now - r.lastActivityAt;
  if (quiet > STALLED_MS) return 'stalled';
  if (quiet > SLOW_MS) return 'slow';
  return 'healthy';
}

export function snapshot(tenantId, now = Date.now()) {
  const out = [];
  for (const r of runs.values()) {
    if (r.tenantId !== tenantId) continue;
    out.push({
      runId: r.runId,
      kind: r.campaignId.endsWith(ENRICH) ? 'enrich' : 'scrape',
      campaignId: r.campaignId.replace(ENRICH, ''),
      stage: r.stage,
      health: health(r, now),
      startedAt: r.startedAt, lastActivityAt: r.lastActivityAt, finishedAt: r.finishedAt,
      quietMs: now - r.lastActivityAt,
      counters: r.counters, sources: r.sources, enrich: r.enrich,
      events: r.events.slice(-40),
    });
  }
  return out.sort((a, b) => b.startedAt - a.startedAt);
}

export function _reset() { runs.clear(); }
