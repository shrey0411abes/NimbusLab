'use client';

import { Cpu, HardDrive, Server } from 'lucide-react';
import React, { useMemo } from 'react';
import { ClusterSummary, HostNode, SchedulingAlgorithm } from '@/lib/types';
import { StatusBadge } from './StatusBadge';

interface InfrastructureUniverseProps {
  hosts: HostNode[];
  clusterSummary: ClusterSummary;
  schedulingAlgorithm: SchedulingAlgorithm;
  selectedHostId?: string | null;
  onSelectHost?: (host: HostNode) => void;
  previewRequest?: { vcpu: number; ramGb: number } | null;
  highlightedHostId?: string | null;
}

function DualTelemetryRing({
  cpuPct,
  ramPct,
}: {
  cpuPct: number;
  ramPct: number;
}) {
  const outerR = 30;
  const innerR = 22;
  const outerC = 2 * Math.PI * outerR;
  const innerC = 2 * Math.PI * innerR;
  const cpuOffset = outerC - (Math.min(100, cpuPct) / 100) * outerC;
  const ramOffset = innerC - (Math.min(100, ramPct) / 100) * innerC;

  const cpuStroke = cpuPct >= 90 ? '#EF4444' : cpuPct >= 75 ? '#F59E0B' : '#38BDF8';
  const ramStroke = ramPct >= 90 ? '#EF4444' : ramPct >= 75 ? '#F59E0B' : '#818CF8';

  return (
    <svg width="76" height="76" viewBox="0 0 76 76" className="shrink-0">
      <circle
        cx="38"
        cy="38"
        r={outerR}
        fill="none"
        stroke="#1C2638"
        strokeWidth="5"
      />
      <circle
        cx="38"
        cy="38"
        r={outerR}
        fill="none"
        stroke={cpuStroke}
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={outerC}
        strokeDashoffset={cpuOffset}
        transform="rotate(-90 38 38)"
        className="transition-all duration-500"
      />
      <circle
        cx="38"
        cy="38"
        r={innerR}
        fill="none"
        stroke="#1C2638"
        strokeWidth="4.5"
      />
      <circle
        cx="38"
        cy="38"
        r={innerR}
        fill="none"
        stroke={ramStroke}
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray={innerC}
        strokeDashoffset={ramOffset}
        transform="rotate(-90 38 38)"
        className="transition-all duration-500"
      />
      <text
        x="38"
        y="36"
        textAnchor="middle"
        className="fill-slate-100 font-mono text-[10px] font-semibold"
      >
        {Math.round(cpuPct)}%
      </text>
      <text
        x="38"
        y="47"
        textAnchor="middle"
        className="fill-indigo-300 font-mono text-[9px]"
      >
        {Math.round(ramPct)}%
      </text>
    </svg>
  );
}

function predictSchedulerTarget(
  hosts: HostNode[],
  req: { vcpu: number; ramGb: number },
  algorithm: SchedulingAlgorithm
): string | null {
  const eligible = hosts.filter(
    (h) =>
      h.status === 'ONLINE' &&
      h.freeVcpu >= req.vcpu &&
      h.freeRamGb + 1e-9 >= req.ramGb
  );
  if (eligible.length === 0) return null;

  if (algorithm === 'FIRST_FIT') {
    return [...eligible].sort((a, b) => a.hostId.localeCompare(b.hostId))[0]?.hostId ?? null;
  }

  return (
    [...eligible].sort((a, b) => {
      const scoreA =
        (a.freeVcpu - req.vcpu) / a.maxVcpu + (a.freeRamGb - req.ramGb) / a.maxRamGb;
      const scoreB =
        (b.freeVcpu - req.vcpu) / b.maxVcpu + (b.freeRamGb - req.ramGb) / b.maxRamGb;
      if (Math.abs(scoreA - scoreB) > 1e-9) return scoreA - scoreB;
      return a.hostId.localeCompare(b.hostId);
    })[0]?.hostId ?? null
  );
}

export function InfrastructureUniverse({
  hosts,
  clusterSummary,
  schedulingAlgorithm,
  selectedHostId,
  onSelectHost,
  previewRequest,
  highlightedHostId,
}: InfrastructureUniverseProps) {
  const predictedTargetId = useMemo(() => {
    if (!previewRequest) return null;
    return predictSchedulerTarget(hosts, previewRequest, schedulingAlgorithm);
  }, [hosts, previewRequest, schedulingAlgorithm]);

  const activePulseHostId = highlightedHostId ?? predictedTargetId;

  return (
    <section className="universe-grid relative overflow-hidden rounded-xl border border-borderSubtle bg-surface1 p-4 lg:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-slate-100">
              Infrastructure Universe
            </h2>
            <span className="rounded border border-borderSubtle bg-surface2 px-2 py-0.5 font-mono text-[10px] text-slate-400">
              4 LOGICAL HOSTS · SIMULATED
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Outer ring: vCPU (1.5x overcommit, max 24) · Inner ring: RAM (1.0x strict, max 32 GB)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <span className="inline-flex items-center gap-1.5 text-sky-300">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            vCPU {clusterSummary.allocatedVcpu}/{clusterSummary.totalMaxVcpu}
          </span>
          <span className="inline-flex items-center gap-1.5 text-indigo-300">
            <span className="h-2 w-2 rounded-full bg-indigo-400" />
            RAM {clusterSummary.allocatedRamGb}/{clusterSummary.totalMaxRamGb} GB
          </span>
        </div>
      </div>

      {/* Topology Canvas: 2x2 Host Nodes linked through Central Control Plane Hub */}
      <div className="relative">
        {/* Background SVG Fabric Lines (Desktop) */}
        <svg
          className="pointer-events-none absolute inset-0 hidden h-full w-full md:block"
          viewBox="0 0 1000 420"
          preserveAspectRatio="none"
        >
          {[
            { id: 'host-01', x1: 240, y1: 105 },
            { id: 'host-02', x1: 760, y1: 105 },
            { id: 'host-03', x1: 240, y1: 315 },
            { id: 'host-04', x1: 760, y1: 315 },
          ].map((bus) => {
            const isActive = activePulseHostId === bus.id;
            return (
              <g key={bus.id}>
                <line
                  x1={bus.x1}
                  y1={bus.y1}
                  x2={500}
                  y2={210}
                  stroke={isActive ? '#10B981' : '#222E44'}
                  strokeWidth={isActive ? 2.5 : 1.5}
                  strokeDasharray={isActive ? '6 4' : undefined}
                />
              </g>
            );
          })}
        </svg>

        <div className="relative z-10 grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-x-28 md:gap-y-6">
          {hosts.map((host) => {
            const isSelected = selectedHostId === host.hostId;
            const isTarget = predictedTargetId === host.hostId;
            const isHighlighted = highlightedHostId === host.hostId;
            const eligibleForPreview = previewRequest
              ? host.status === 'ONLINE' &&
                host.freeVcpu >= previewRequest.vcpu &&
                host.freeRamGb + 1e-9 >= previewRequest.ramGb
              : true;

            return (
              <div
                key={host.hostId}
                role={onSelectHost ? 'button' : undefined}
                tabIndex={onSelectHost ? 0 : undefined}
                onClick={() => onSelectHost?.(host)}
                onKeyDown={(e) => {
                  if (onSelectHost && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectHost(host);
                  }
                }}
                className={`group rounded-xl border p-4 transition-all ${
                  onSelectHost ? 'cursor-pointer' : ''
                } ${
                  isTarget || isHighlighted
                    ? 'border-emerald-400/70 bg-surface2 shadow-[0_0_0_1px_rgba(16,185,129,0.25)]'
                    : isSelected
                      ? 'border-sky-400/60 bg-surface2'
                      : previewRequest && !eligibleForPreview
                        ? 'border-borderSubtle/60 bg-surface1/70 opacity-60'
                        : 'border-borderSubtle bg-surface2/80 hover:border-slate-600'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <DualTelemetryRing
                      cpuPct={host.cpuUtilizationPct}
                      ramPct={host.ramUtilizationPct}
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-emerald-300">
                          {host.hostId}
                        </span>
                        <StatusBadge value={host.status} />
                        {isTarget && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                            SCHEDULER TARGET
                          </span>
                        )}
                        {isHighlighted && !isTarget && (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                            ACTIVE PLACEMENT
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium text-slate-100">{host.name}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {host.zone} · {host.physicalCpuCores}C / {host.physicalRamGb}G Phys
                      </p>
                    </div>
                  </div>
                </div>

                {/* Capacity Numeric Readouts */}
                <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-borderSubtle/70 bg-surface1/80 px-3 py-2 font-mono text-[11px] tabular-nums">
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Cpu className="h-3.5 w-3.5 text-sky-400" />
                    <span>
                      {host.allocatedVcpu}/{host.maxVcpu} vCPU
                    </span>
                    <span className="text-slate-500">({host.freeVcpu} free)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <HardDrive className="h-3.5 w-3.5 text-indigo-400" />
                    <span>
                      {host.allocatedRamGb}/{host.maxRamGb} GB
                    </span>
                    <span className="text-slate-500">({host.freeRamGb} free)</span>
                  </div>
                </div>

                {/* Placed VM Slots */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {host.vms.length === 0 ? (
                    <span className="font-mono text-[11px] text-slate-500">
                      Idle — 0 workloads placed
                    </span>
                  ) : (
                    host.vms.map((vm, idx) => (
                      <span
                        key={`${vm.id}-${idx}`}
                        title={
                          vm.redacted
                            ? `External Tenant (${vm.vcpu} vCPU, ${vm.ramGb} GB)`
                            : `${vm.name} (${vm.status}) — ${vm.vcpu} vCPU, ${vm.ramGb} GB`
                        }
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                          vm.redacted
                            ? 'border-slate-700/70 bg-surface3/50 text-slate-400'
                            : vm.status === 'RUNNING'
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                              : 'border-slate-600 bg-surface1 text-slate-400'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            vm.status === 'RUNNING'
                              ? vm.redacted
                                ? 'bg-slate-400'
                                : 'bg-emerald-400'
                              : 'border border-slate-500'
                          }`}
                        />
                        {vm.redacted ? `External (${vm.vcpu}C/${vm.ramGb}G)` : vm.name}
                      </span>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Central Control Plane Hub (Desktop Overlay Badge, Inline on Mobile) */}
        <div className="mt-4 flex justify-center md:pointer-events-none md:absolute md:inset-0 md:mt-0 md:items-center">
          <div className="pointer-events-auto flex flex-col items-center gap-1 rounded-xl border border-emerald-500/35 bg-surface1/95 px-4 py-2.5 text-center shadow-lg">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-300">
              <Server className="h-3.5 w-3.5" />
              CONTROL HUB
            </div>
            <StatusBadge value={schedulingAlgorithm} />
            <span className="font-mono text-[10px] tabular-nums text-slate-400">
              {clusterSummary.runningVmCount} Running VMs
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
