import { useState } from 'react';
import toast from 'react-hot-toast';
import { Play, Loader2 } from 'lucide-react';
import apiClient from '../api/client.js';
import { usePipeline } from '../hooks/usePipeline.js';
import { usePipelineLive } from '../hooks/usePipelineLive.js';

const SCRAPE_STAGES = [
  ['query-gen', 'Queries'],
  ['scraping', 'Scrape'],
  ['dedupe', 'Dedupe'],
  ['insert', 'Save'],
];

const HEALTH = {
  idle:    { label: 'Idle',    color: 'var(--text-3)',  hint: '' },
  healthy: { label: 'Running', color: 'var(--success)', hint: 'Making progress.' },
  slow:    { label: 'Slow',    color: 'var(--warm)',    hint: 'No activity for a while. A model call may be running.' },
  stalled: { label: 'Stalled', color: 'var(--error)',   hint: 'No activity for over 5 minutes. Check the server logs.' },
};

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

function Stat({ label, value }) {
  return (
    <div>
      <div className="text-lg tabular-nums" style={{ color: 'var(--text-1)' }}>{value}</div>
      <div className="text-xs" style={{ color: 'var(--text-3)' }}>{label}</div>
    </div>
  );
}

function Queue({ rabbit }) {
  if (!rabbit) return null;
  if (!rabbit.connected) return <span style={{ color: 'var(--error)' }}>Queue broker disconnected</span>;
  const p = rabbit.queues?.pipeline_jobs;
  const e = rabbit.queues?.enrich_jobs;
  const fmt = (q) => (q ? `${q.waiting} waiting` : 'n/a');
  const none = (q) => q && q.consumers === 0;
  return (
    <span>
      Queue: scrape {fmt(p)}, enrich {fmt(e)}
      {(none(p) || none(e)) && <span style={{ color: 'var(--error)' }}> · no worker attached</span>}
    </span>
  );
}

function Section({ title, subtitle, run, fetchedAt, action, children }) {
  const health = run ? run.health : 'idle';
  const h = HEALTH[health];
  const active = health !== 'idle';
  const quietMs = run ? run.quietMs + (Date.now() - fetchedAt) : 0;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-block h-2 w-2 rounded-full flex-shrink-0" style={{ backgroundColor: h.color }} />
          <span className="text-sm font-medium" style={{ color: 'var(--text-1)' }}>{title}</span>
          <span className="text-xs" style={{ color: h.color }}>{h.label}</span>
          <span className="text-xs hidden sm:inline" style={{ color: 'var(--text-3)' }}>· {subtitle}</span>
        </div>
        {action}
      </div>

      {!run && (
        <p className="text-sm" style={{ color: 'var(--text-3)' }}>Nothing has run since the server started.</p>
      )}

      {run && (
        <>
          {active && (
            <p className="text-sm" style={{ color: health === 'healthy' ? 'var(--text-2)' : h.color }}>
              Last activity {ago(quietMs)} ago. {h.hint}
            </p>
          )}
          {children(run, active)}
          <details open={active || health === 'stalled'}>
            <summary className="text-xs cursor-pointer select-none" style={{ color: 'var(--text-3)' }}>
              Activity log ({run.events.length})
            </summary>
            <ul className="mt-2 space-y-0.5 max-h-40 overflow-y-auto font-mono text-xs">
              {[...run.events].reverse().map((e, i) => (
                <li key={i} className="flex gap-3" style={{ color: e.level === 'error' ? 'var(--error)' : e.level === 'warn' ? 'var(--warm)' : 'var(--text-2)' }}>
                  <span className="tabular-nums" style={{ color: 'var(--text-3)' }}>{clock(e.at)}</span>
                  <span>{e.message}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

function RunButton({ onClick, busy, label }) {
  return (
    <button onClick={onClick} disabled={busy} className="btn-secondary py-1 px-2.5 text-xs">
      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
      {label}
    </button>
  );
}

export default function PipelineLive() {
  const { data, fetchedAt, isError, refetch } = usePipelineLive();
  const { trigger, triggerLoading } = usePipeline();
  const [enrichBusy, setEnrichBusy] = useState(false);
  if (isError) return null;
  if (!data) return <div className="card p-4 text-sm" style={{ color: 'var(--text-3)' }}>Loading pipeline status…</div>;

  const scrape = data.runs.find((r) => r.kind === 'scrape');
  const enrich = data.runs.find((r) => r.kind === 'enrich');
  const scrapeBusy = triggerLoading || (scrape && scrape.health !== 'idle');
  const enrichRunning = enrich && enrich.health !== 'idle';

  async function runEnrich() {
    setEnrichBusy(true);
    try {
      const { data: res } = await apiClient.post('/pipeline/enrich', {});
      const queued = res.results.some((r) => r.queued);
      toast(queued ? 'Enrichment queued' : 'Enrichment is already running');
      refetch();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not start enrichment');
    } finally {
      setEnrichBusy(false);
    }
  }

  return (
    <section className="card p-4 space-y-5" aria-live="polite">
      <Section
        title="Scraping"
        subtitle="collects and saves new leads"
        run={scrape}
        fetchedAt={fetchedAt}
        action={<RunButton onClick={trigger} busy={scrapeBusy} label="Scrape now" />}
      >
        {(run, active) => {
          const idx = SCRAPE_STAGES.findIndex(([k]) => k === run.stage);
          return (
            <>
              <ol className="flex items-center gap-1 text-xs">
                {SCRAPE_STAGES.map(([k, label], i) => {
                  const done = !active || i < idx;
                  const current = active && i === idx;
                  return (
                    <li key={k} className="flex items-center gap-1">
                      <span className="px-2 py-1 rounded" style={{
                        color: current ? 'var(--text-1)' : done ? 'var(--text-2)' : 'var(--text-3)',
                        backgroundColor: current ? 'var(--active)' : 'transparent',
                        border: '1px solid ' + (current ? 'var(--border-md)' : 'transparent'),
                      }}>{label}</span>
                      {i < SCRAPE_STAGES.length - 1 && <span style={{ color: 'var(--border-strong)' }}>›</span>}
                    </li>
                  );
                })}
              </ol>
              <div className="grid grid-cols-4 gap-3">
                <Stat label="scraped" value={run.counters.scraped} />
                <Stat label="duplicates" value={run.counters.dupes} />
                <Stat label="saved" value={run.counters.inserted} />
                <Stat label="errors" value={run.counters.errors} />
              </div>
            </>
          );
        }}
      </Section>

      <div style={{ borderTop: '1px solid var(--border)' }} />

      <Section
        title="Enrichment"
        subtitle="writes outreach for the best saved leads"
        run={enrich}
        fetchedAt={fetchedAt}
        action={<RunButton onClick={runEnrich} busy={enrichBusy || enrichRunning} label="Enrich now" />}
      >
        {(run, active) => (
          <>
            <div className="grid grid-cols-4 gap-3">
              <Stat label="enriched this run" value={run.enrich.total ? `${run.enrich.done}/${run.enrich.total}` : run.counters.enriched} />
              <Stat label="last call" value={run.enrich.lastCallMs != null ? `${(run.enrich.lastCallMs / 1000).toFixed(1)}s` : 'n/a'} />
              <Stat label="errors" value={run.counters.errors} />
            </div>
            {active && run.enrich.current && (
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>Enriching {run.enrich.current}</p>
            )}
          </>
        )}
      </Section>

      <p className="text-xs" style={{ color: 'var(--text-3)' }}><Queue rabbit={data.rabbit} /></p>
    </section>
  );
}
