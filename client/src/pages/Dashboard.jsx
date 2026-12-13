import { useState, useCallback } from 'react';
import { Play, Settings } from 'lucide-react';
import StatsCards from '../components/StatsCards.jsx';
import FiltersPanel from '../components/FiltersPanel.jsx';
import LeadTable from '../components/LeadTable.jsx';
import ExportButton from '../components/ExportButton.jsx';
import ManualCategoryModal from '../components/ManualCategoryModal.jsx';
import PipelineLive from '../components/PipelineLive.jsx';
import CampaignQuickAction from '../components/CampaignQuickAction.jsx';
import { useLeads } from '../hooks/useLeads.js';
import { useSocket } from '../hooks/useSocket.js';
import { usePipeline } from '../hooks/usePipeline.js';
import { useCampaign } from '../context/CampaignContext.jsx';
import { Link } from 'react-router-dom';

const DEFAULT_FILTERS = { page: 1, limit: 25, sortBy: 'created_at', sortDir: 'desc' };

// ── Empty state ───────────────────────────────────────────────────────────────

function EmptyState({ trigger, triggerLoading, pipelineRunning }) {
  const busy = triggerLoading || pipelineRunning;
  return (
    <div
      className="rounded-lg flex flex-col items-center justify-center py-16 px-8 text-center"
      style={{ background: 'var(--card)', border: '1px dashed var(--border-strong)' }}
    >
      <h2 className="text-base font-medium" style={{ color: 'var(--text-1)' }}>No leads yet</h2>
      <p className="text-sm mt-1 max-w-sm" style={{ color: 'var(--text-3)' }}>
        Run the pipeline to collect your first batch. Progress shows in the panel above.
      </p>
      <div className="flex items-center gap-2 mt-5">
        <button onClick={trigger} disabled={busy} className="btn-primary">
          <Play className="w-4 h-4" />
          {pipelineRunning ? 'Pipeline running' : 'Run pipeline'}
        </button>
        <Link to="/settings" className="btn-secondary">
          <Settings className="w-4 h-4" />
          Settings
        </Link>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [selectedLead, setSelectedLead] = useState(null);
  const { currentCampaign } = useCampaign();
  const { data: pipelineData, trigger, triggerLoading } = usePipeline();

  const effectiveFilters = currentCampaign
    ? { ...filters, campaignId: currentCampaign.id }
    : filters;

  const { data, isLoading } = useLeads(effectiveFilters);

  useSocket({
    onNewLeads: () => setFilters((f) => ({ ...f, _refresh: Date.now() })),
    onPipelineDone: () => setFilters((f) => ({ ...f })),
  });

  const handleFiltersChange = useCallback((next) => setFilters(next), []);
  const handleCategorize = useCallback((lead) => setSelectedLead(lead), []);

  const hasLeads = !isLoading && (data?.total ?? 0) > 0;
  const isEmpty  = !isLoading && (data?.total ?? 0) === 0;

  return (
    <div className="space-y-5">
      {/* Page header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-1)' }}>Dashboard</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            {isLoading ? 'Loading…' : hasLeads ? `${data.total.toLocaleString()} leads collected` : 'Ready to drip'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <CampaignQuickAction />
          {hasLeads && <ExportButton filters={effectiveFilters} />}
        </div>
      </div>

      <PipelineLive />

      {/* Empty state OR data view */}
      {isEmpty ? (
        <EmptyState trigger={trigger} triggerLoading={triggerLoading} pipelineRunning={!!pipelineData?.isRunning} />
      ) : (
        <>
          <StatsCards campaignId={currentCampaign?.id} />
          <FiltersPanel filters={filters} onChange={handleFiltersChange} />
          <LeadTable
            leads={data?.leads ?? []}
            total={data?.total ?? 0}
            filters={filters}
            onFiltersChange={handleFiltersChange}
            onCategorize={handleCategorize}
            newLeadIds={new Set()}
            loading={isLoading}
          />
        </>
      )}

      <ManualCategoryModal
        lead={selectedLead}
        isOpen={!!selectedLead}
        onClose={() => setSelectedLead(null)}
      />
    </div>
  );
}
