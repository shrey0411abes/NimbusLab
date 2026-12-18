'use client';

import {
  Activity,
  Cpu,
  CreditCard,
  LayoutGrid,
  LogOut,
  Menu,
  PlusCircle,
  Server,
  Shield,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/apiClient';
import { SchedulingAlgorithm } from '@/lib/types';
import { StatusBadge } from './StatusBadge';

interface ControlPlaneShellProps {
  children: React.ReactNode;
  schedulingAlgorithm?: SchedulingAlgorithm;
  onAlgorithmChanged?: () => void;
}

const NAV_ITEMS = [
  { href: '/', label: 'Command Center', icon: LayoutGrid },
  { href: '/hosts', label: 'Host Explorer', icon: Server },
  { href: '/vms', label: 'Virtual Machines', icon: Cpu },
  { href: '/vms/new', label: 'Provision VM', icon: PlusCircle },
  { href: '/tenants', label: 'Tenants & RBAC', icon: Users },
  { href: '/billing', label: 'Usage Billing', icon: CreditCard },
  { href: '/activity', label: 'Event Log', icon: Activity },
];

export function ControlPlaneShell({
  children,
  schedulingAlgorithm,
  onAlgorithmChanged,
}: ControlPlaneShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, tenants, activeTenantId, setActiveTenantId, logout, loading } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [wakeState, setWakeState] = useState<'checking' | 'waking' | 'ready' | 'degraded'>('checking');
  const [switchingAlgo, setSwitchingAlgo] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    let active = true;
    const slowTimer = setTimeout(() => {
      if (active) setWakeState((prev) => (prev === 'checking' ? 'waking' : prev));
    }, 1500);

    async function probeControlPlane() {
      try {
        const liveRes = await fetch('/api/cp-health', { cache: 'no-store' });
        const readyRes = await fetch('/api/cp-health/ready', { cache: 'no-store' });
        if (!active) return;
        clearTimeout(slowTimer);
        setWakeState(liveRes.ok && readyRes.ok ? 'ready' : 'degraded');
      } catch {
        if (!active) return;
        clearTimeout(slowTimer);
        setWakeState('degraded');
      }
    }

    void probeControlPlane();
    return () => {
      active = false;
      clearTimeout(slowTimer);
    };
  }, []);

  async function handleToggleAlgorithm() {
    if (!schedulingAlgorithm || user?.globalRole !== 'GLOBAL_ADMIN') return;
    const nextAlgo: SchedulingAlgorithm =
      schedulingAlgorithm === 'BEST_FIT' ? 'FIRST_FIT' : 'BEST_FIT';
    setSwitchingAlgo(true);
    try {
      await apiRequest('/api/config/scheduler', {
        method: 'PATCH',
        body: { schedulingAlgorithm: nextAlgo },
      });
      onAlgorithmChanged?.();
    } finally {
      setSwitchingAlgo(false);
    }
  }

  async function handleLogout() {
    await logout();
    router.replace('/login');
  }

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="space-y-3 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
          <p className="font-mono text-xs text-slate-400">
            Initializing NimbusLab Simulated Control Plane...
          </p>
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-surface1 p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 font-mono text-sm font-bold text-emerald-400">
              NL
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-slate-100">NimbusLab</p>
              <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                IaaS Simulator
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-surface3 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Active Tenant Selector */}
        <div className="space-y-1.5 rounded-lg border border-borderSubtle bg-surface2 p-2.5">
          <label
            htmlFor="tenant-switcher"
            className="block font-mono text-[10px] uppercase tracking-wider text-slate-400"
          >
            Active Tenant Scope
          </label>
          {tenants.length > 0 ? (
            <select
              id="tenant-switcher"
              value={activeTenantId ?? ''}
              onChange={(e) => setActiveTenantId(e.target.value)}
              className="w-full rounded border border-borderSubtle bg-surface1 px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {tenants.map((t) => (
                <option key={t.tenantId} value={t.tenantId}>
                  {t.name} ({t.role})
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-slate-400">No tenant memberships</p>
          )}
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                  active
                    ? 'border border-emerald-500/30 bg-emerald-500/10 font-medium text-emerald-300'
                    : 'text-slate-300 hover:bg-surface2 hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-borderSubtle pt-4">
        <div className="rounded-lg border border-borderSubtle bg-surface2/60 p-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium text-slate-200">{user.name}</span>
            {user.globalRole === 'GLOBAL_ADMIN' && (
              <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                <Shield className="h-2.5 w-2.5" />
                ADMIN
              </span>
            )}
          </div>
          <p className="truncate font-mono text-[11px] text-slate-400">{user.email}</p>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Desktop Rail */}
      <aside className="hidden w-60 shrink-0 border-r border-borderSubtle lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 w-64 border-r border-borderSubtle">{sidebarContent}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-borderSubtle bg-surface1/95 px-4 backdrop-blur-sm lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded p-1.5 text-slate-300 hover:bg-surface2 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="inline-flex items-center gap-1.5 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-sky-300">
              SIMULATED INFRASTRUCTURE
            </span>
          </div>

          <div className="flex items-center gap-3">
            {schedulingAlgorithm && (
              <div className="flex items-center gap-2">
                <span className="hidden text-xs text-slate-400 sm:inline">Scheduler:</span>
                <StatusBadge value={schedulingAlgorithm} />
                {user.globalRole === 'GLOBAL_ADMIN' && (
                  <button
                    type="button"
                    disabled={switchingAlgo}
                    onClick={handleToggleAlgorithm}
                    className="rounded border border-borderSubtle bg-surface2 px-2 py-1 font-mono text-[11px] text-slate-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-50"
                  >
                    {switchingAlgo
                      ? 'Switching...'
                      : `Switch to ${schedulingAlgorithm === 'BEST_FIT' ? 'FIRST_FIT' : 'BEST_FIT'}`}
                  </button>
                )}
              </div>
            )}
          </div>
        </header>

        {wakeState === 'waking' && (
          <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200 lg:px-6">
            Waking NimbusLab Simulated Control Plane (free-tier cold start, ~30s)...
          </div>
        )}
        {wakeState === 'degraded' && (
          <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-200 lg:px-6">
            Control plane readiness probe reported degraded connectivity. Verify backend `/health/ready`.
          </div>
        )}

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
