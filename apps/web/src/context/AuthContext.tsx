'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, ensureCsrfToken, setInMemoryCsrfToken } from '@/lib/apiClient';
import { TenantInfo, UserInfo } from '@/lib/types';

interface AuthContextValue {
  user: UserInfo | null;
  tenants: TenantInfo[];
  activeTenantId: string | null;
  setActiveTenantId: (tenantId: string) => void;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (input: {
    email: string;
    password: string;
    name: string;
    workspaceName?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [activeTenantId, setActiveTenantIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const syncTenants = useCallback((nextTenants: TenantInfo[]) => {
    setTenants(nextTenants);
    setActiveTenantIdState((prev) => {
      if (prev && nextTenants.some((t) => t.tenantId === prev)) return prev;
      return nextTenants[0]?.tenantId ?? null;
    });
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      await ensureCsrfToken().catch(() => null);
      const data = await apiRequest<{ user: UserInfo; tenants: TenantInfo[] }>('/api/auth/me');
      setUser(data.user);
      syncTenants(data.tenants);
    } catch {
      setUser(null);
      setTenants([]);
      setActiveTenantIdState(null);
    } finally {
      setLoading(false);
    }
  }, [syncTenants]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await apiRequest<{ user: UserInfo; tenants: TenantInfo[]; csrfToken: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: { email, password },
        }
      );
      setUser(data.user);
      syncTenants(data.tenants);
    },
    [syncTenants]
  );

  const register = useCallback(
    async (input: { email: string; password: string; name: string; workspaceName?: string }) => {
      const data = await apiRequest<{ user: UserInfo; tenants: TenantInfo[]; csrfToken: string }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: input,
        }
      );
      setUser(data.user);
      syncTenants(data.tenants);
    },
    [syncTenants]
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setInMemoryCsrfToken(null);
      setUser(null);
      setTenants([]);
      setActiveTenantIdState(null);
    }
  }, []);

  const setActiveTenantId = useCallback((tenantId: string) => {
    setActiveTenantIdState(tenantId);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        tenants,
        activeTenantId,
        setActiveTenantId,
        loading,
        login,
        register,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
