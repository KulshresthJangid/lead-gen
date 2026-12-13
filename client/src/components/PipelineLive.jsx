import { usePipelineLive } from '../hooks/usePipelineLive.js';

const STAGES = [
  ['query-gen', 'Queries'],
  ['scraping', 'Scrape'],
  ['dedupe', 'Dedupe'],
  ['insert', 'Save'],
  ['enriching', 'Enrich'],
];

const HEALTH = {
  idle:    { label: 'Idle',    color: 'var(--text-3)',  hint: 'No run in progress.' },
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

function clock(t) {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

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
  if (!rabbit.connected) {
    return <span style={{ color: 'var(--error)' }}>Queue broker disconnected</span>;
  }
  const p = rabbit.queues?.pipeline_jobs;
  const e = rabbit.queues?.enrich_jobs;
  const fmt = (q) => (q ? `${q.waiting} waiting` : 'n/a');
  const noConsumer = (q) => q && q.consumers === 0;
  return (
    <span>
      Queue: pipeline {fmt(p)}, enrich {fmt(e)}
      {(noConsumer(p) || noConsumer(e)) && (
        <span style={{ color: 'var(--error)' }}> · no worker attached</span>
      )}
    </span>
  );
}

export default function PipelineLive() {
  const { data, fetchedAt, isError } = usePipelineLive();
  if (isError) return null;
  if (!data) return <div className="card p-4 text-sm" style={{ color: 'var(--text-3)' }}>Loading pipeline status…</div>;

  const run = data.runs[0];
  const health = run ? run.health : 'idle';
  const h = HEALTH[health];
  const active = health !== 'idle';
  const quietMs = run ? run.quietMs + (Date.now() - fetchedAt) : 0;
  const stageIdx = run ? STAGES.findIndex(([k]) => k === run.stage) : -1;

  return (
    <section className="card p-4 space-y-4" aria-live="polite">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: h.color }} />
          <span className="text-sm font-medium" style={{ color: 'var(--text-1)' }}>Pipeline · {h.label}</span>
        </div>
        <div className="text-xs text-right" style={{ color: 'var(--text-3)' }}>
          <Queue rabbit={data.rabbit} />
        </div>
      </div>

      {!run && (
        <p className="text-sm" style={{ color: 'var(--text-3)' }}>
          No run since the server started. Start one with Run, or wait for the schedule.
        </p>
      )}

      {run && (
        <>
          <ol className="flex items-center gap-1 text-xs">
            {STAGES.map(([k, label], i) => {
              const done = !active ? true : i < stageIdx;
              const current = active && i === stageIdx;
              return (
                <li key={k} className="flex items-center gap-1">
                  <span
                    className="px-2 py-1 rounded"
                    style={{
                      color: current ? 'var(--text-1)' : done ? 'var(--text-2)' : 'var(--text-3)',
                      backgroundColor: current ? 'var(--active)' : 'transparent',
                      border: '1px solid ' + (current ? 'var(--border-md)' : 'transparent'),
                    }}
                  >
                    {label}
                  </span>
                  {i < STAGES.length - 1 && <span style={{ color: 'var(--border-strong)' }}>›</span>}
                </li>
              );
            })}
          </ol>

          {active && (
            <p className="text-sm" style={{ color: health === 'healthy' ? 'var(--text-2)' : h.color }}>
              Last activity {ago(quietMs)} ago. {h.hint}
            </p>
          )}

          <div className="grid grid-cols-5 gap-3">
            <Stat label="scraped" value={run.counters.scraped} />
            <Stat label="duplicates" value={run.counters.dupes} />
            <Stat label="saved" value={run.counters.inserted} />
            <Stat label="enriched" value={run.enrich.total ? `${run.enrich.done}/${run.enrich.total}` : run.counters.enriched} />
            <Stat label="errors" value={run.counters.errors} />
          </div>

          {run.stage === 'enriching' && run.enrich.current && (
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              Enriching {run.enrich.current}
              {run.enrich.lastCallMs != null && ` · last call ${(run.enrich.lastCallMs / 1000).toFixed(1)}s`}
            </p>
          )}

          <details open={active || health === 'stalled'}>
            <summary className="text-xs cursor-pointer select-none" style={{ color: 'var(--text-3)' }}>
              Activity log ({run.events.length})
            </summary>
            <ul className="mt-2 space-y-0.5 max-h-48 overflow-y-auto font-mono text-xs">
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
    </section>
  );
}
