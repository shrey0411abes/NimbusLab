'use client';

import { Activity, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ControlPlaneShell } from '@/components/ControlPlaneShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, ApiRequestError } from '@/lib/apiClient';
import { VmEventDto } from '@/lib/types';

export default function ActivityLogPage() {
  const { user, activeTenantId } = useAuth();
  const [events, setEvents] = useState<VmEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const query =
        user.globalRole === 'GLOBAL_ADMIN' || !activeTenantId
          ? '/api/events?limit=60'
          : `/api/events?tenantId=${encodeURIComponent(activeTenantId)}&limit=60`;
      const res = await apiRequest<{ events: VmEventDto[] }>(query);
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load event log.');
    } finally {
      setLoading(false);
    }
  }, [user, activeTenantId]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  return (
    <ControlPlaneShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
              Operational Event Log
            </h1>
            <p className="text-sm text-slate-400">
              Immutable UTC audit stream of scheduler decisions, restarts, and rejections.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadEvents()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface1 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-surface2"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        <div className="rounded-xl border border-borderSubtle bg-surface1 p-5">
          {loading ? (
            <div className="h-48 animate-pulse rounded bg-surface2" />
          ) : events.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No operational events recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-borderSubtle">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Activity className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="font-mono font-semibold text-sky-300">{ev.eventType}</span>
                      {ev.algorithm && <StatusBadge value={ev.algorithm} />}
                      {ev.fromHostId && ev.toHostId && ev.fromHostId !== ev.toHostId && (
                        <span className="font-mono text-[11px] text-amber-300">
                          {ev.fromHostId} → {ev.toHostId}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-300">{ev.reason}</p>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {new Date(ev.createdAt).toISOString().replace('T', ' ').slice(0, 19)} UTC
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ControlPlaneShell>
  );
}
