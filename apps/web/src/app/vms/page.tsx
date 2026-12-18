'use client';

import { Play, PlusCircle, RefreshCw, Square, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { ControlPlaneShell } from '@/components/ControlPlaneShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, ApiRequestError } from '@/lib/apiClient';
import { SchedulingAlgorithm, VirtualMachineDto, VmEventDto } from '@/lib/types';

export default function VirtualMachinesPage() {
  const { user, activeTenantId } = useAuth();
  const [vms, setVms] = useState<VirtualMachineDto[]>([]);
  const [schedulingAlgorithm, setSchedulingAlgorithm] = useState<SchedulingAlgorithm>('BEST_FIT');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [busyVmId, setBusyVmId] = useState<string | null>(null);
  const [confirmTerminateVm, setConfirmTerminateVm] = useState<VirtualMachineDto | null>(null);
  const [detailVm, setDetailVm] = useState<{ vm: VirtualMachineDto; events: VmEventDto[] } | null>(
    null
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const loadVms = useCallback(async () => {
    if (!user) return;
    try {
      const params = new URLSearchParams();
      if (activeTenantId) params.set('tenantId', activeTenantId);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);

      const [vmRes, cfgRes] = await Promise.all([
        apiRequest<{ vms: VirtualMachineDto[] }>(`/api/vms?${params.toString()}`),
        apiRequest<{ schedulingAlgorithm: SchedulingAlgorithm }>('/api/config/scheduler'),
      ]);
      setVms(vmRes.vms);
      setSchedulingAlgorithm(cfgRes.schedulingAlgorithm);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiRequestError ? err.message : 'Unable to load virtual machines.',
      });
    } finally {
      setLoading(false);
    }
  }, [user, activeTenantId, statusFilter]);

  useEffect(() => {
    void loadVms();
  }, [loadVms]);

  async function handleAction(vm: VirtualMachineDto, action: 'start' | 'stop' | 'terminate') {
    setBusyVmId(vm.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        vm: VirtualMachineDto;
        message: string;
        relocatedFromHostId?: string;
      }>(`/api/vms/${vm.id}`, {
        method: 'PATCH',
        body: { action },
      });
      setFeedback({ type: 'success', text: res.message });
      setConfirmTerminateVm(null);
      await loadVms();
      if (detailVm?.vm.id === vm.id) {
        await openDetail(vm.id);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiRequestError ? err.message : `Failed to ${action} VM.`,
      });
    } finally {
      setBusyVmId(null);
    }
  }

  async function openDetail(vmId: string) {
    try {
      const data = await apiRequest<{ vm: VirtualMachineDto; events: VmEventDto[] }>(
        `/api/vms/${vmId}`
      );
      setDetailVm(data);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiRequestError ? err.message : 'Failed to load VM details.',
      });
    }
  }

  return (
    <ControlPlaneShell
      schedulingAlgorithm={schedulingAlgorithm}
      onAlgorithmChanged={() => void loadVms()}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
              Virtual Machines
            </h1>
            <p className="text-sm text-slate-400">
              Manage simulated VM lifecycles (`RUNNING`, `STOPPED`, `TERMINATED`).
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-borderSubtle bg-surface1 px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="RUNNING">RUNNING</option>
              <option value="STOPPED">STOPPED</option>
              <option value="TERMINATED">TERMINATED</option>
            </select>
            <button
              type="button"
              onClick={() => void loadVms()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface1 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-surface2"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <Link
              href="/vms/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Provision VM
            </Link>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs ${
              feedback.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-borderSubtle bg-surface1">
          {loading ? (
            <div className="h-52 animate-pulse bg-surface1 p-6" />
          ) : vms.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-200">
                No virtual machines found in this scope.
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Provision a simulated VM to see automatic scheduler placement in action.
              </p>
              <Link
                href="/vms/new"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                Provision First VM
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-borderSubtle bg-surface2 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Assigned Host</th>
                    <th className="px-4 py-3">Resources</th>
                    <th className="px-4 py-3">OS Image</th>
                    <th className="px-4 py-3">Scheduler</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderSubtle">
                  {vms.map((vm) => {
                    const isBusy = busyVmId === vm.id;
                    return (
                      <tr key={vm.id} className="hover:bg-surface2/50">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => void openDetail(vm.id)}
                            className="font-medium text-slate-100 hover:text-emerald-300 hover:underline"
                          >
                            {vm.name}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge value={vm.status} />
                        </td>
                        <td className="px-4 py-3 font-mono text-sky-300">{vm.hostId}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-200">
                          {vm.vcpu} vCPU · {vm.ramGb} GB
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-300">{vm.osImage}</td>
                        <td className="px-4 py-3">
                          <StatusBadge value={vm.placementStrategyUsed} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {vm.status === 'STOPPED' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleAction(vm, 'start')}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                              >
                                <Play className="h-3 w-3" />
                                {isBusy ? 'Starting...' : 'Start'}
                              </button>
                            )}
                            {vm.status === 'RUNNING' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleAction(vm, 'stop')}
                                className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                              >
                                <Square className="h-3 w-3" />
                                {isBusy ? 'Stopping...' : 'Stop'}
                              </button>
                            )}
                            {vm.status !== 'TERMINATED' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmTerminateVm(vm)}
                                className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                Terminate
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* VM Detail & Event Timeline */}
        {detailVm && (
          <div className="rounded-xl border border-borderSubtle bg-surface1 p-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-100">{detailVm.vm.name}</h2>
                  <StatusBadge value={detailVm.vm.status} />
                </div>
                <p className="mt-1 font-mono text-xs text-slate-400">
                  Host: {detailVm.vm.hostId} · {detailVm.vm.vcpu} vCPU · {detailVm.vm.ramGb} GB ·{' '}
                  {detailVm.vm.osImage}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailVm(null)}
                className="rounded p-1 text-slate-400 hover:bg-surface2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 divide-y divide-borderSubtle border-t border-borderSubtle">
              {detailVm.events.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-sky-300">{ev.eventType}</span>{' '}
                    <span className="text-slate-300">— {ev.reason}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-500">
                    {new Date(ev.createdAt).toISOString().replace('T', ' ').slice(0, 19)} UTC
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Terminate Confirmation Modal */}
        {confirmTerminateVm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-md rounded-xl border border-borderSubtle bg-surface1 p-6">
              <h3 className="text-base font-semibold text-slate-100">
                Terminate {confirmTerminateVm.name}?
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                Termination is permanent. Any active CPU/RAM allocations on{' '}
                <span className="font-mono text-sky-300">{confirmTerminateVm.hostId}</span> will be
                released and closed billing will be recorded in UTC.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmTerminateVm(null)}
                  className="rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-surface3"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyVmId === confirmTerminateVm.id}
                  onClick={() => void handleAction(confirmTerminateVm, 'terminate')}
                  className="rounded-lg bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                >
                  {busyVmId === confirmTerminateVm.id ? 'Terminating...' : 'Confirm Terminate'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ControlPlaneShell>
  );
}
