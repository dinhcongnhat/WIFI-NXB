'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { api, jwtRemainingMs, refreshSessionToken, type RefreshedSessionPayload } from '@/lib/api';
import { type AdminRole, type FeaturePermissions, isAdminRole, normalizePermissions } from '@/lib/permissions';
import { adminPageFor, canOpenAdminPage } from '@/components/admin/navigation';

interface AuthState {
  token: string | null;
  username: string | null;
  loading: boolean;
  role: AdminRole | null;
  permissions: FeaturePermissions;
  mfaEnabled: boolean;
  mfaSetupRequired: boolean;
  passwordChangeRequired: boolean;
  passwordExpired: boolean;
  idleTimeoutSeconds: number;
  persistentSession: boolean;
  sessionTtlSeconds: number;
}

interface SessionIdentityPayload {
  role: AdminRole;
  username: string;
  permissions?: FeaturePermissions;
  mfaEnabled?: boolean;
  mfaSetupRequired?: boolean;
  passwordChangeRequired?: boolean;
  passwordExpired?: boolean;
  idleTimeoutSeconds?: number;
  persistentSession?: boolean;
  sessionTtlSeconds?: number;
}

interface AuthContextType extends AuthState {
  /** Edit access to the feature that owns the current page. */
  canOperate: boolean;
  /** Superadmin: accounts, system settings, raw API. */
  canAdmin: boolean;
  login: (username: string, password: string, code?: string) => Promise<'ready' | 'mfa-required'>;
  logout: () => Promise<void>;
  refreshSession: (nextToken?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const EMPTY_AUTH: AuthState = {
  token: null,
  username: null,
  loading: false,
  role: null,
  permissions: {},
  mfaEnabled: false,
  mfaSetupRequired: false,
  passwordChangeRequired: false,
  passwordExpired: false,
  idleTimeoutSeconds: 0,
  persistentSession: false,
  sessionTtlSeconds: 0,
};

const PROACTIVE_REFRESH_THRESHOLD_MS = 2 * 60 * 60 * 1000; // Refresh 8h access JWT when < 2h remain
const MOUNT_SLIDE_THRESHOLD_MS = 4 * 60 * 60 * 1000; // Slide 30d refresh cookie when access JWT is past half-life

function isTokenExpired(token: string | null): boolean {
  if (!token) return true;
  try {
    const payloadBase64 = token.split('.')[1];
    if (!payloadBase64) return true;
    const normalized = payloadBase64.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    if (!payload.exp) return false;
    return Date.now() >= payload.exp * 1000;
  } catch {
    return true;
  }
}

function stateFromIdentity(token: string, data: SessionIdentityPayload): AuthState {
  const nextRole = isAdminRole(data.role) ? data.role : null;
  return {
    token,
    username: data.username,
    loading: false,
    role: nextRole,
    permissions: normalizePermissions(data.permissions),
    mfaEnabled: data.mfaEnabled === true,
    mfaSetupRequired: data.mfaSetupRequired === true,
    passwordChangeRequired: data.passwordChangeRequired === true,
    passwordExpired: data.passwordExpired === true,
    idleTimeoutSeconds: typeof data.idleTimeoutSeconds === 'number' ? data.idleTimeoutSeconds : 0,
    persistentSession: data.persistentSession === true,
    sessionTtlSeconds: typeof data.sessionTtlSeconds === 'number' ? data.sessionTtlSeconds : 0,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ ...EMPTY_AUTH, loading: true });

  const refreshSession = useCallback(async (explicitToken?: string) => {
    const activeToken = explicitToken ?? localStorage.getItem('token');
    if (isTokenExpired(activeToken)) {
      const refreshed = await refreshSessionToken();
      if (refreshed.status === 'ok' && isAdminRole(refreshed.data.role)) {
        setState(stateFromIdentity(refreshed.data.token, refreshed.data as SessionIdentityPayload));
        return;
      }
      if (refreshed.status === 'unauthorized') {
        localStorage.removeItem('token');
        localStorage.removeItem('username');
        setState(EMPTY_AUTH);
        return;
      }
      setState(current => ({ ...current, loading: false }));
      return;
    }
    try {
      const res = await api.get<{ data: SessionIdentityPayload }>('/api/auth/me', activeToken || undefined);
      const latestToken = localStorage.getItem('token') || activeToken;
      if (latestToken && isAdminRole(res.data?.role)) {
        setState(stateFromIdentity(latestToken, res.data));
      } else {
        setState(current => ({ ...current, loading: false }));
      }
    } catch {
      setState(current => ({ ...current, loading: false }));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      const token = localStorage.getItem('token');
      const username = localStorage.getItem('username');

      if (!token || isTokenExpired(token)) {
        // Recover seamlessly via the HttpOnly 30-day refresh cookie when the 8h access token expired or localStorage was cleared.
        const refreshed = await refreshSessionToken();
        if (!active) return;
        if (refreshed.status === 'ok' && isAdminRole(refreshed.data.role)) {
          setState(stateFromIdentity(refreshed.data.token, refreshed.data as SessionIdentityPayload));
          return;
        }
        if (refreshed.status === 'unauthorized') {
          localStorage.removeItem('token');
          localStorage.removeItem('username');
          setState(EMPTY_AUTH);
          return;
        }
        // Temporary network/5xx outage: do not destroy localStorage so reload/online can recover.
        setState(EMPTY_AUTH);
        return;
      }

      setState({ ...EMPTY_AUTH, token, username, loading: true });
      try {
        const res = await api.get<{ data: SessionIdentityPayload }>('/api/auth/me', token);
        if (!active) return;
        const latestToken = localStorage.getItem('token') || token;
        if (isAdminRole(res.data?.role)) {
          setState(stateFromIdentity(latestToken, res.data));
          if (res.data.persistentSession && jwtRemainingMs(latestToken) < MOUNT_SLIDE_THRESHOLD_MS) {
            void refreshSessionToken();
          }
        } else {
          setState(current => ({ ...current, loading: false }));
        }
      } catch {
        if (active) setState(current => ({ ...current, loading: false }));
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setState(EMPTY_AUTH);
    };
    const handleRefreshed = (event: Event) => {
      const detail = (event as CustomEvent<RefreshedSessionPayload>).detail;
      if (detail?.token && isAdminRole(detail.role)) {
        setState(stateFromIdentity(detail.token, detail as SessionIdentityPayload));
      } else if (detail?.token) {
        setState(current => ({ ...current, token: detail.token }));
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== 'token') return;
      if (!event.newValue) {
        setState(EMPTY_AUTH);
      } else {
        setState(current => (current.token === event.newValue ? current : { ...current, token: event.newValue }));
      }
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    window.addEventListener('auth:refreshed', handleRefreshed);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
      window.removeEventListener('auth:refreshed', handleRefreshed);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const login = useCallback(async (username: string, password: string, code?: string) => {
    const res = await api.post<{
      success: boolean;
      data: SessionIdentityPayload & {
        token: string;
        mfaRequired?: boolean;
      };
    }>('/api/auth/login', { username, password, ...(code ? { code } : {}) });
    if (res.data.mfaRequired) return 'mfa-required' as const;
    localStorage.setItem('token', res.data.token);
    localStorage.setItem('username', res.data.username);
    setState(stateFromIdentity(res.data.token, res.data));
    return 'ready' as const;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {}
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    setState(EMPTY_AUTH);
  }, []);

  // Keep long-lived sessions fresh across sleep/wake, tab switches, and PWA resumes.
  useEffect(() => {
    if (!state.token || state.loading || !state.persistentSession) return;
    const ensureFresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const currentToken = localStorage.getItem('token') || state.token;
      if (!currentToken || isTokenExpired(currentToken) || jwtRemainingMs(currentToken) < PROACTIVE_REFRESH_THRESHOLD_MS) {
        void refreshSessionToken();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') ensureFresh();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', ensureFresh);
    const timer = window.setInterval(ensureFresh, 15 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', ensureFresh);
      window.clearInterval(timer);
    };
  }, [state.token, state.loading, state.persistentSession]);

  // Client-side idle session auto-lock (active only when server enables TCVN idle timeout > 0).
  const lastActivityRef = useRef<number>(Date.now());
  useEffect(() => {
    if (!state.token || state.loading || !state.idleTimeoutSeconds || state.idleTimeoutSeconds <= 0) return;
    lastActivityRef.current = Date.now();
    const timeoutMs = Math.max(60, state.idleTimeoutSeconds) * 1000;
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    for (const ev of events) window.addEventListener(ev, markActive, { passive: true });
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        void logout();
      }
    }, 10_000);
    return () => {
      for (const ev of events) window.removeEventListener(ev, markActive);
      window.clearInterval(timer);
    };
  }, [state.token, state.loading, state.idleTimeoutSeconds, logout]);

  // Null outside the App Router (isolated component renders).
  const pathname = usePathname() ?? '';
  const canOperate = canOpenAdminPage(adminPageFor(pathname), state.role, state.permissions, 'edit');

  return (
    <AuthContext.Provider
      value={{
        ...state,
        canOperate,
        canAdmin: state.role === 'SUPERADMIN',
        login,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
