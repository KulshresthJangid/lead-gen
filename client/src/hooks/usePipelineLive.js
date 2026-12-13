import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '../api/client.js';
import { useSocket } from './useSocket.js';

// Live pipeline telemetry. Polls every 3s while a run is active, 10s otherwise,
// and refetches immediately on socket progress events.
export function usePipelineLive() {
  const qc = useQueryClient();
  useSocket({ onPipelineProgress: () => qc.invalidateQueries({ queryKey: ['pipelineLive'] }) });

  const query = useQuery({
    queryKey: ['pipelineLive'],
    queryFn: () => apiClient.get('/pipeline/live').then((r) => r.data),
    refetchInterval: (q) => (q.state.data?.overall && q.state.data.overall !== 'idle' ? 3000 : 10000),
    staleTime: 0,
  });

  // Tick once a second so "last activity Ns ago" keeps counting between fetches.
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  return { ...query, fetchedAt: query.dataUpdatedAt };
}
