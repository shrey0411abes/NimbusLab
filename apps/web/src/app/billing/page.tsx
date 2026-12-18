'use client';

import { CreditCard, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ControlPlaneShell } from '@/components/ControlPlaneShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, ApiRequestError } from '@/lib/apiClient';
import { TenantBillReport } from '@/lib/types';

export default function BillingPage() {
  const { user, activeTenantId } = useAuth();
  const [bill, setBill] = useState<TenantBillReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBill = useCallback(async () => {
    if (!user || !activeTenantId) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const res = await apiRequest<TenantBillReport>(`/api/tenants/${activeTenantId}/bill`);
      setBill(res);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to fetch billing report.');
    } finally {
      setLoading(false);
    }
  }, [user, activeTenantId]);

  useEffect(() => {
    void loadBill();
  }, [loadBill]);

  return (
    <ControlPlaneShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
              Usage-Based Billing (Simulated INR)
            </h1>
            <p className="text-sm text-slate-400">
              Rates: ₹3.00 / vCPU-hr + ₹0.50 / GB RAM-hr · STOPPED VMs accrue ₹0.00/hr · UTC
              interval ledger.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadBill()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface1 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-surface2"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Recalculate (UTC)
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {loading ? (
          <div className="h-64 animate-pulse rounded-xl border border-borderSubtle bg-surface1" />
        ) : !bill ? (
          <div className="rounded-xl border border-borderSubtle bg-surface1 p-8 text-center text-sm text-slate-400">
            Select an active tenant workspace to inspect simulated usage billing.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-borderSubtle bg-surface1 p-4">
                <p className="text-xs text-slate-400">Total Accrued Bill</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-300">
                  ₹{bill.summary.totalChargesInr.toFixed(4)}
                </p>
              </div>
              <div className="rounded-xl border border-borderSubtle bg-surface1 p-4">
                <p className="text-xs text-slate-400">Active Hourly Burn Rate</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-sky-300">
                  ₹{bill.summary.hourlyBurnRateInr.toFixed(2)}/hr
                </p>
              </div>
              <div className="rounded-xl border border-borderSubtle bg-surface1 p-4">
                <p className="text-xs text-slate-400">Closed Interval Charges</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-200">
                  ₹{bill.summary.closedChargesInr.toFixed(4)}
                </p>
              </div>
              <div className="rounded-xl border border-borderSubtle bg-surface1 p-4">
                <p className="text-xs text-slate-400">Live Running Accrual</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-indigo-300">
                  ₹{bill.summary.liveAccruingChargesInr.toFixed(4)}
                </p>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-borderSubtle bg-surface1">
              <div className="flex items-center justify-between border-b border-borderSubtle px-5 py-3">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-slate-100">
                    Per-VM Billing Breakdown — {bill.tenantName}
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-slate-400">
                  Calculated {new Date(bill.calculatedAt).toISOString().slice(0, 19)}Z
                </span>
              </div>

              {bill.perVmBreakdown.length === 0 ? (
                <p className="p-6 text-xs text-slate-400">
                  No VMs billed under this tenant yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-borderSubtle bg-surface2 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="px-4 py-3">VM Name</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Spec</th>
                        <th className="px-4 py-3">Burn Rate</th>
                        <th className="px-4 py-3">Run Hours</th>
                        <th className="px-4 py-3 text-right">Total (INR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borderSubtle">
                      {bill.perVmBreakdown.map((item) => (
                        <tr key={item.vmId} className="hover:bg-surface2/40">
                          <td className="px-4 py-3 font-medium text-slate-100">{item.vmName}</td>
                          <td className="px-4 py-3">
                            <StatusBadge value={item.status} />
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-300">
                            {item.vcpu} vCPU · {item.ramGb} GB
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-300">
                            ₹{item.hourlyRateInr.toFixed(2)}/hr
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-300">
                            {item.totalRunHours.toFixed(4)} h
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-emerald-300">
                            ₹{item.totalCostInr.toFixed(4)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </ControlPlaneShell>
  );
}
