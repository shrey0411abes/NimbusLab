'use client';

import { ShieldCheck, UserPlus, Users } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ControlPlaneShell } from '@/components/ControlPlaneShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, ApiRequestError } from '@/lib/apiClient';

interface TenantDetail {
  tenant: { tenantId: string; name: string; slug: string; status: string; createdAt: string };
  members: Array<{ userId: string; email: string; name: string; role: string }>;
}

export default function TenantsPage() {
  const { user, tenants, activeTenantId, setActiveTenantId, refreshSession } = useAuth();
  const [newTenantName, setNewTenantName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'TENANT_ADMIN' | 'TENANT_MEMBER' | 'TENANT_VIEWER'>(
    'TENANT_MEMBER'
  );
  const [detail, setDetail] = useState<TenantDetail | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);

  const loadTenantDetail = useCallback(async () => {
    if (!user || !activeTenantId) {
      setDetail(null);
      return;
    }
    try {
      const res = await apiRequest<TenantDetail>(`/api/tenants/${activeTenantId}`);
      setDetail(res);
    } catch {
      setDetail(null);
    }
  }, [user, activeTenantId]);

  useEffect(() => {
    void loadTenantDetail();
  }, [loadTenantDetail]);

  async function handleCreateTenant(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ tenant: { tenantId: string; name: string } }>('/api/tenants', {
        method: 'POST',
        body: { name: newTenantName },
      });
      setNewTenantName('');
      await refreshSession();
      setActiveTenantId(res.tenant.tenantId);
      setFeedback({ type: 'success', text: `Created tenant workspace "${res.tenant.name}".` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiRequestError ? err.message : 'Unable to create tenant.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTenantId) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ member: { email: string; role: string } }>(
        `/api/tenants/${activeTenantId}/members`,
        {
          method: 'POST',
          body: { email: inviteEmail, role: inviteRole },
        }
      );
      setInviteEmail('');
      setFeedback({
        type: 'success',
        text: `Assigned ${res.member.email} as ${res.member.role}.`,
      });
      await loadTenantDetail();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiRequestError ? err.message : 'Unable to add member.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ControlPlaneShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Tenant Management &amp; Isolation
          </h1>
          <p className="text-sm text-slate-400">
            Backend-enforced multi-tenant RBAC. Users can only manage resources within authorized
            tenants.
          </p>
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

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Workspaces List & Create */}
          <div className="space-y-4 rounded-xl border border-borderSubtle bg-surface1 p-5">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-100">Your Tenant Workspaces</h2>
            </div>

            <div className="space-y-2">
              {tenants.map((t) => (
                <button
                  key={t.tenantId}
                  type="button"
                  onClick={() => setActiveTenantId(t.tenantId)}
                  className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-xs transition-colors ${
                    activeTenantId === t.tenantId
                      ? 'border-emerald-500/50 bg-emerald-500/10 text-slate-100'
                      : 'border-borderSubtle bg-surface2 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <div>
                    <p className="font-semibold">{t.name}</p>
                    <p className="font-mono text-[11px] text-slate-400">{t.slug}</p>
                  </div>
                  <StatusBadge value={t.role} />
                </button>
              ))}
            </div>

            <form
              onSubmit={handleCreateTenant}
              className="space-y-3 border-t border-borderSubtle pt-4"
            >
              <label htmlFor="new-tenant" className="block text-xs font-medium text-slate-300">
                Create New Tenant Workspace
              </label>
              <div className="flex gap-2">
                <input
                  id="new-tenant"
                  type="text"
                  required
                  minLength={2}
                  value={newTenantName}
                  onChange={(e) => setNewTenantName(e.target.value)}
                  placeholder="Analytics Team"
                  className="flex-1 rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  Create
                </button>
              </div>
            </form>
          </div>

          {/* Active Tenant Members */}
          <div className="space-y-4 rounded-xl border border-borderSubtle bg-surface1 p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-sky-400" />
              <h2 className="text-base font-semibold text-slate-100">
                Members — {detail?.tenant.name ?? 'Select a tenant'}
              </h2>
            </div>

            {detail ? (
              <>
                <div className="divide-y divide-borderSubtle rounded-lg border border-borderSubtle bg-surface2">
                  {detail.members.map((m) => (
                    <div
                      key={m.userId}
                      className="flex items-center justify-between px-3 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-medium text-slate-200">{m.name}</p>
                        <p className="font-mono text-[11px] text-slate-400">{m.email}</p>
                      </div>
                      <StatusBadge value={m.role} />
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleAddMember}
                  className="space-y-3 border-t border-borderSubtle pt-4"
                >
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Add / Update Registered User</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="user@domain.com"
                      className="min-w-[180px] flex-1 rounded-lg border border-borderSubtle bg-surface2 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <select
                      value={inviteRole}
                      onChange={(e) =>
                        setInviteRole(
                          e.target.value as 'TENANT_ADMIN' | 'TENANT_MEMBER' | 'TENANT_VIEWER'
                        )
                      }
                      className="rounded-lg border border-borderSubtle bg-surface2 px-2.5 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="TENANT_MEMBER">TENANT_MEMBER</option>
                      <option value="TENANT_ADMIN">TENANT_ADMIN</option>
                      <option value="TENANT_VIEWER">TENANT_VIEWER</option>
                    </select>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      Assign
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <p className="text-xs text-slate-400">Select a tenant workspace to inspect members.</p>
            )}
          </div>
        </div>
      </div>
    </ControlPlaneShell>
  );
}
