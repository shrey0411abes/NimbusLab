'use client';

import { Lock, Mail, Server } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { ApiRequestError } from '@/lib/apiClient';

export default function LoginPage() {
  const router = useRouter();
  const { login, user, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      router.replace('/');
    }
  }, [loading, user, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      router.replace('/');
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.message : 'Unable to sign in. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-borderSubtle bg-surface1 md:grid-cols-2">
        <div className="flex flex-col justify-between border-b border-borderSubtle bg-surface2/60 p-8 md:border-b-0 md:border-r">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 font-mono text-[11px] text-sky-300">
              SIMULATED CLOUD CONTROL PLANE
            </div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10 font-mono text-base font-bold text-emerald-400">
                NL
              </div>
              <div>
                <h1 className="text-xl font-semibold text-slate-100">NimbusLab</h1>
                <p className="text-xs text-slate-400">Mini IaaS Infrastructure Simulator</p>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-slate-300">
              Simulate 4-host compute scheduling, CPU overcommit (1.5x), strict RAM allocation,
              tenant-isolated VM lifecycles, and UTC usage-based billing.
            </p>
          </div>

          <div className="mt-8 space-y-2 rounded-xl border border-borderSubtle bg-surface1 p-4 font-mono text-xs text-slate-400">
            <div className="flex items-center gap-2 text-slate-200">
              <Server className="h-3.5 w-3.5 text-emerald-400" />
              <span>Cluster Spec (Simulated)</span>
            </div>
            <p>4 Logical Hosts · 16 Cores (24 vCPU @ 1.5x) · 32 GB RAM</p>
            <p>Schedulers: Best-Fit (default) &amp; First-Fit</p>
            <p>Billing: ₹3.00/vCPU-hr + ₹0.50/GB RAM-hr (Running only)</p>
          </div>
        </div>

        <div className="p-8">
          <h2 className="text-lg font-semibold text-slate-100">Sign in to Control Plane</h2>
          <p className="mt-1 text-xs text-slate-400">
            Protected via HttpOnly session cookies and CSRF tokens.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-xs font-medium text-slate-300">
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-lg border border-borderSubtle bg-surface2 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-borderSubtle bg-surface2 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {submitting ? 'Authenticating...' : 'Sign In'}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-slate-400">
            New operator?{' '}
            <Link href="/register" className="font-medium text-emerald-400 hover:underline">
              Create an isolated workspace
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
