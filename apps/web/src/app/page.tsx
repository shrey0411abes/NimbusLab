'use client';

import { Activity, PlusCircle, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { CapacityMeter } from '@/components/CapacityMeter';
import { ControlPlaneShell } from '@/components/ControlPlaneShell';
import { InfrastructureUniverse } from '@/components/InfrastructureUniverse';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, ApiRequestError } from '@/lib/apiClient';
import { HostNode, HostsResponse, VmEventDto } from '@/lib/types';

export default function CommandCenterPage() {
  const { user, activeTenantId } = useAuth();
  const [hostData, setHostData] = useState<HostsResponse | null>(null);
  const [events, setEvents] = useState<VmEventDto[]>([]);
  const [selectedHost, setSelectedHost] = useState<HostNode | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const eventPath = activeTenantId
        ? `/api/events?tenantId=${encodeURIComponent(activeTenantId)}&limit=10`
        : '/api/events?limit=10';
      const [hostsRes, eventsRes] = await Promise.all([
        apiRequest<HostsResponse>('/api/hosts'),
        apiRequest<{ events: VmEventDto[] }>(eventPath),
      ]);
      setHostData(hostsRes);
      setEvents(eventsRes.events);
      setSelectedHost((prev) =>
        prev ? hostsRes.hosts.find((h) => h.hostId === prev.hostId) ?? null : null
      );
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Failed to load cluster state.');
    } finally {
      setLoading(false);
    }
  }, [user, activeTenantId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <ControlPlaneShell
      schedulingAlgorithm={hostData?.schedulingAlgorithm}
      onAlgorithmChanged={() => void loadData()}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
              Command Center
            </h1>
            <p className="text-sm text-slate-400">
              Real-time simulated cluster topology, capacity telemetry, and placement audit.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface1 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-surface2"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <Link
              href="/vms/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Provision VM
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {loading || !hostData ? (
          <div className="h-80 animate-pulse rounded-xl border border-borderSubtle bg-surface1" />
        ) : (
          <>
            {/* Cluster Telemetry Strip */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-borderSubtle bg-surface1 p-4">
                <CapacityMeter
                  label="Cluster vCPU Allocation (Simulated 1.5x Overcommit)"
                  used={hostData.clusterSummary.allocatedVcpu}
                  max={hostData.clusterSummary.totalMaxVcpu}
                  physicalLimit={hostData.clusterSummary.totalPhysicalCpu}
                  unit="vCPU"
                  accent="cpu"
                />
              </div>
              <div className="rounded-xl border border-borderSubtle bg-surface1 p-4">
                <CapacityMeter
                  label="Cluster RAM Allocation (Strict 1.0x — No Overcommit)"
                  used={hostData.clusterSummary.allocatedRamGb}
                  max={hostData.clusterSummary.totalMaxRamGb}
                  unit="GB"
                  accent="ram"
                />
              </div>
            </div>

            {/* Signature Infrastructure Universe */}
            <InfrastructureUniverse
              hosts={hostData.hosts}
              clusterSummary={hostData.clusterSummary}
              schedulingAlgorithm={hostData.schedulingAlgorithm}
              selectedHostId={selectedHost?.hostId ?? null}
              onSelectHost={(host) => setSelectedHost(host)}
            />

            {/* Host Inspector Drawer (Inline Panel when a host is clicked) */}
            {selectedHost && (
              <div className="rounded-xl border border-sky-500/40 bg-surface1 p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-sky-300">
                        {selectedHost.hostId}
                      </span>
                      <StatusBadge value={selectedHost.status} />
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-slate-100">
                      {selectedHost.name} · {selectedHost.zone}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedHost(null)}
                    className="rounded p-1 text-slate-400 hover:bg-surface2 hover:text-slate-200"
                    aria-label="Close inspector"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <CapacityMeter
                    label="vCPU Allocation"
                    used={selectedHost.allocatedVcpu}
                    max={selectedHost.maxVcpu}
                    physicalLimit={selectedHost.physicalCpuCores}
                    unit="vCPU"
                    accent="cpu"
                  />
                  <CapacityMeter
                    label="RAM Allocation"
                    used={selectedHost.allocatedRamGb}
                    max={selectedHost.maxRamGb}
                    unit="GB"
                    accent="ram"
                  />
                </div>

                <div className="mt-4">
                  <h4 className="mb-2 font-mono text-xs uppercase tracking-wider text-slate-400">
                    Assigned Workloads ({selectedHost.vms.length})
                  </h4>
                  {selectedHost.vms.length === 0 ? (
                    <p className="text-xs text-slate-500">No VMs currently assigned to this host.</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {selectedHost.vms.map((vm, i) => (
                        <div
                          key={`${vm.id}-${i}`}
                          className="flex items-center justify-between rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-200">{vm.name}</p>
                            <p className="font-mono text-[11px] text-slate-400">
                              {vm.vcpu} vCPU · {vm.ramGb} GB
                            </p>
                          </div>
                          <StatusBadge value={vm.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Recent Operational Events */}
            <div className="rounded-xl border border-borderSubtle bg-surface1 p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Recent Operational Events
                  </h3>
                </div>
                <Link href="/activity" className="text-xs text-emerald-400 hover:underline">
                  View full log
                </Link>
              </div>
              {events.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No lifecycle or scheduling events recorded yet. Provision a VM to inspect placement
                  decisions.
                </p>
              ) : (
                <div className="divide-y divide-borderSubtle">
                  {events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-sky-300">
                            {ev.eventType}
                          </span>
                          {ev.algorithm && <StatusBadge value={ev.algorithm} />}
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
          </>
        )}
      </div>
    </ControlPlaneShell>
  );
}
