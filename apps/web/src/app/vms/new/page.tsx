'use client';

import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { ControlPlaneShell } from '@/components/ControlPlaneShell';
import { InfrastructureUniverse } from '@/components/InfrastructureUniverse';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, ApiRequestError } from '@/lib/apiClient';
import { HostsResponse, OsImageSpec, VirtualMachineDto } from '@/lib/types';

const PRESET_FLAVORS = [
  { label: 'Nano', vcpu: 1, ramGb: 0.5 },
  { label: 'Micro', vcpu: 1, ramGb: 1 },
  { label: 'Small', vcpu: 2, ramGb: 4 },
  { label: 'Medium', vcpu: 4, ramGb: 8 },
  { label: 'Large', vcpu: 8, ramGb: 16 },
  { label: 'XLarge', vcpu: 16, ramGb: 32 },
];

export default function NewVmPage() {
  const router = useRouter();
  const { user, tenants, activeTenantId } = useAuth();

  const [hostsData, setHostsData] = useState<HostsResponse | null>(null);
  const [images, setImages] = useState<OsImageSpec[]>([]);
  const [name, setName] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [vcpu, setVcpu] = useState<number>(2);
  const [ramGb, setRamGb] = useState<number>(4);
  const [osImage, setOsImage] = useState('ubuntu-24.04-lts');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    vm: VirtualMachineDto;
    reason: string;
  } | null>(null);

  useEffect(() => {
    if (activeTenantId && !tenantId) {
      setTenantId(activeTenantId);
    } else if (tenants[0]?.tenantId && !tenantId) {
      setTenantId(tenants[0].tenantId);
    }
  }, [activeTenantId, tenants, tenantId]);

  const loadContext = useCallback(async () => {
    if (!user) return;
    try {
      const [hostsRes, imgRes] = await Promise.all([
        apiRequest<HostsResponse>('/api/hosts'),
        apiRequest<{ images: OsImageSpec[] }>('/api/images'),
      ]);
      setHostsData(hostsRes);
      setImages(imgRes.images);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load placement state.');
    }
  }, [user]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const estimatedHourlyInr = (vcpu * 3.0 + ramGb * 0.5).toFixed(2);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCreatedBanner(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        vm: VirtualMachineDto;
        placementDecision: { selectedHostId: string; reason: string };
      }>('/api/vms', {
        method: 'POST',
        body: { name, tenantId, vcpu, ramGb, osImage },
      });
      setCreatedBanner({
        vm: res.vm,
        reason: res.placementDecision.reason,
      });
      setName('');
      await loadContext();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'VM provisioning rejected.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ControlPlaneShell
      schedulingAlgorithm={hostsData?.schedulingAlgorithm}
      onAlgorithmChanged={() => void loadContext()}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Provision Virtual Machine
          </h1>
          <p className="text-sm text-slate-400">
            Automatic simulated placement using the active cluster scheduler.
          </p>
        </div>

        {createdBanner && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              <div className="text-xs">
                <p className="font-semibold text-emerald-200">
                  Provisioned {createdBanner.vm.name} on {createdBanner.vm.hostId}
                </p>
                <p className="mt-0.5 text-emerald-300/90">{createdBanner.reason}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => router.push('/vms')}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Manage VMs
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left: Form */}
          <form
            onSubmit={handleSubmit}
            className="space-y-5 rounded-xl border border-borderSubtle bg-surface1 p-5 xl:col-span-5"
          >
            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="vm-name" className="block text-xs font-medium text-slate-300">
                VM Name
              </label>
              <input
                id="vm-name"
                type="text"
                required
                minLength={2}
                maxLength={64}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="api-worker-01"
                className="w-full rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="vm-tenant" className="block text-xs font-medium text-slate-300">
                Target Tenant
              </label>
              <select
                id="vm-tenant"
                required
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="w-full rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {tenants.map((t) => (
                  <option key={t.tenantId} value={t.tenantId}>
                    {t.name} ({t.role})
                  </option>
                ))}
              </select>
            </div>

            {/* Flavor Presets */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-300">Quick Flavor Presets</span>
              <div className="grid grid-cols-3 gap-2">
                {PRESET_FLAVORS.map((f) => {
                  const active = vcpu === f.vcpu && ramGb === f.ramGb;
                  return (
                    <button
                      key={f.label}
                      type="button"
                      onClick={() => {
                        setVcpu(f.vcpu);
                        setRamGb(f.ramGb);
                      }}
                      className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200'
                          : 'border-borderSubtle bg-surface2 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <p className="font-semibold">{f.label}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {f.vcpu}C · {f.ramGb}G
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Integer vCPU & 0.5 GB Step RAM */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="vm-vcpu" className="block text-xs font-medium text-slate-300">
                  vCPU (Integer 1–24)
                </label>
                <input
                  id="vm-vcpu"
                  type="number"
                  min={1}
                  max={24}
                  step={1}
                  required
                  value={vcpu}
                  onChange={(e) => setVcpu(Math.max(1, Math.min(24, Math.trunc(Number(e.target.value) || 1))))}
                  className="w-full rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="vm-ram" className="block text-xs font-medium text-slate-300">
                  RAM GB (0.5 steps, 0.5–32)
                </label>
                <input
                  id="vm-ram"
                  type="number"
                  min={0.5}
                  max={32}
                  step={0.5}
                  required
                  value={ramGb}
                  onChange={(e) => {
                    const val = Number(e.target.value) || 0.5;
                    const snapped = Math.round(val * 2) / 2;
                    setRamGb(Math.max(0.5, Math.min(32, snapped)));
                  }}
                  className="w-full rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {/* OS Image Cards */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-300">
                Operating System Image
              </span>
              <div className="space-y-2">
                {images.map((img) => {
                  const selected = osImage === img.id;
                  return (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setOsImage(img.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                        selected
                          ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200'
                          : 'border-borderSubtle bg-surface2 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div>
                        <p className="font-medium">{img.name}</p>
                        <p className="text-[11px] text-slate-400">{img.description}</p>
                      </div>
                      <span className="font-mono text-[10px] text-slate-400">{img.family}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Rate Estimator */}
            <div className="flex items-center justify-between rounded-lg border border-borderSubtle bg-surface2 px-3.5 py-2.5 font-mono text-xs">
              <span className="text-slate-400">Simulated Running Rate</span>
              <span className="font-semibold tabular-nums text-emerald-300">
                ₹{estimatedHourlyInr} / hr
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting || !tenantId}
              className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {submitting ? 'Scheduling & Provisioning...' : 'Provision Simulated VM'}
            </button>
          </form>

          {/* Right: Live Placement Preview in Infrastructure Universe */}
          <div className="xl:col-span-7">
            {hostsData ? (
              <InfrastructureUniverse
                hosts={hostsData.hosts}
                clusterSummary={hostsData.clusterSummary}
                schedulingAlgorithm={hostsData.schedulingAlgorithm}
                previewRequest={{ vcpu, ramGb }}
                highlightedHostId={createdBanner?.vm.hostId ?? null}
              />
            ) : (
              <div className="h-96 animate-pulse rounded-xl border border-borderSubtle bg-surface1" />
            )}
          </div>
        </div>
      </div>
    </ControlPlaneShell>
  );
}
