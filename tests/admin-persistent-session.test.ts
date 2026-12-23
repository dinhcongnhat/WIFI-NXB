import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import jwt from 'jsonwebtoken';

const mocks = vi.hoisted(() => ({
  findAdmin: vi.fn(),
  settingFind: vi.fn(),
  settingUpsert: vi.fn(),
  auditCreate: vi.fn(),
  redisGet: new Map<string, string>(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    admin: { findUnique: mocks.findAdmin },
    systemSetting: { findUnique: mocks.settingFind, upsert: mocks.settingUpsert },
    auditLog: { create: mocks.auditCreate },
  },
}));

vi.mock('@/lib/redis', () => ({
  redis: {
    set: vi.fn(async (k: string, v: string) => {
      mocks.redisGet.set(k, v);
      return 'OK';
    }),
    exists: vi.fn(async (k: string) => (mocks.redisGet.has(k) ? 1 : 0)),
    del: vi.fn(async (...keys: string[]) => {
      let count = 0;
      for (const k of keys) if (mocks.redisGet.delete(k)) count++;
      return count;
    }),
    eval: vi.fn(async () => [1, 60000]),
  },
}));

import { signToken, verifyToken } from '@/lib/auth';
import {
  DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
  REFRESH_COOKIE_NAME,
  effectiveIdleTimeoutSeconds,
  persistentSessionEnabled,
  refreshTokenTtlSeconds,
  signRefreshToken,
  verifyRefreshToken,
} from '@/lib/admin-session';
import { POST as refreshPOST } from '@/app/api/auth/refresh/route';
import { POST as logoutPOST } from '@/app/api/auth/logout/route';
import { api, authenticatedFetch, isJwtKnownExpired } from '@/lib/api';

const baseAdmin = {
  id: 'admin-1',
  username: 'admin',
  role: 'SUPERADMIN',
  permissions: {},
  disabled: false,
  mfaEnabled: true,
  mfaGeneration: 'gen-1',
  tokenVersion: 3,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

describe('Persistent 30-day sliding session & TCVN toggle', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisGet.clear();
    process.env.JWT_SECRET = 'vitest-only-signing-secret-not-for-deployment-2026';
    process.env.NEXT_PUBLIC_APP_URL = 'https://wifi.nxbctqg.net';
    process.env.ADMIN_IDLE_TIMEOUT_ENABLED = 'false';
    delete process.env.ADMIN_PERSISTENT_SESSION_ENABLED;
    delete process.env.ADMIN_REFRESH_TTL_SECONDS;
    mocks.findAdmin.mockResolvedValue(baseAdmin);
    mocks.settingFind.mockResolvedValue({
      value: { version: 1, accountType: 'ADMIN', lastLoginAt: new Date().toISOString(), passwordChangedAt: new Date().toISOString() },
    });
    mocks.settingUpsert.mockResolvedValue({});
    mocks.auditCreate.mockResolvedValue({});
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.unstubAllGlobals();
  });

  it('enforces strict separation between 8h access JWTs and 30d refresh JWTs', () => {
    const access = signToken({ id: 'u1', username: 'admin', role: 'SUPERADMIN', tv: 1 });
    const refresh = signRefreshToken({ id: 'u1', username: 'admin', role: 'SUPERADMIN', tv: 1 });

    expect(verifyToken(access)).toMatchObject({ id: 'u1' });
    expect(verifyToken(refresh)).toBeNull();
    expect(verifyRefreshToken(access)).toBeNull();

    const refreshPayload = verifyRefreshToken(refresh)!;
    expect(refreshPayload).toMatchObject({ id: 'u1', typ: 'refresh' });
    expect(typeof refreshPayload.sid).toBe('string');
    expect((refreshPayload.exp as number) - (refreshPayload.iat as number)).toBe(DEFAULT_REFRESH_TOKEN_TTL_SECONDS);
  });

  it('switches cleanly between 30-day persistent mode and strict TCVN 5m idle-lock mode via env', () => {
    // Persistent operational mode
    const persistentEnv = { ADMIN_IDLE_TIMEOUT_ENABLED: 'false' };
    expect(effectiveIdleTimeoutSeconds('SUPERADMIN', persistentEnv)).toBe(0);
    expect(effectiveIdleTimeoutSeconds('EDITOR', persistentEnv)).toBe(0);
    expect(persistentSessionEnabled(persistentEnv)).toBe(true);
    expect(refreshTokenTtlSeconds(persistentEnv)).toBe(30 * 24 * 60 * 60);

    // Strict TCVN Level 2 mode
    const strictEnv = { ADMIN_IDLE_TIMEOUT_ENABLED: 'true' };
    expect(effectiveIdleTimeoutSeconds('SUPERADMIN', strictEnv)).toBe(300);
    expect(effectiveIdleTimeoutSeconds('EDITOR', strictEnv)).toBe(900);
    expect(persistentSessionEnabled(strictEnv)).toBe(false);

    // Custom refresh TTL & disable via 0
    expect(refreshTokenTtlSeconds({ ADMIN_REFRESH_TTL_SECONDS: '604800' })).toBe(604800);
    expect(refreshTokenTtlSeconds({ ADMIN_REFRESH_TTL_SECONDS: '0' })).toBe(0);
    expect(persistentSessionEnabled({ ADMIN_IDLE_TIMEOUT_ENABLED: 'false', ADMIN_REFRESH_TTL_SECONDS: '0' })).toBe(false);
  });

  it('refreshes an expired access session seamlessly with a valid 30d HttpOnly refresh cookie and slides the cookie', async () => {
    const refresh = signRefreshToken({
      id: baseAdmin.id,
      username: baseAdmin.username,
      role: baseAdmin.role,
      tv: baseAdmin.tokenVersion,
      mfaGeneration: baseAdmin.mfaGeneration,
      sid: 'session-family-1',
    });

    const req = new NextRequest('https://wifi.nxbctqg.net/api/auth/refresh', {
      method: 'POST',
      headers: {
        origin: 'https://wifi.nxbctqg.net',
        'sec-fetch-site': 'same-origin',
        cookie: `${REFRESH_COOKIE_NAME}=${refresh}`,
      },
    });

    const res = await refreshPOST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      success: true,
      data: {
        username: 'admin',
        role: 'SUPERADMIN',
        idleTimeoutSeconds: 0,
        persistentSession: true,
        sessionTtlSeconds: DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
      },
    });
    expect(verifyToken(body.data.token)).toMatchObject({ id: 'admin-1', tv: 3, mfaGeneration: 'gen-1' });

    const setCookies = res.headers.getSetCookie();
    const refreshCookie = setCookies.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    expect(refreshCookie).toBeTruthy();
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('Path=/api/auth');
    expect(refreshCookie).toContain(`Max-Age=${DEFAULT_REFRESH_TOKEN_TTL_SECONDS}`);

    const nextRefreshValue = refreshCookie!.split(';')[0].split('=')[1];
    expect(verifyRefreshToken(nextRefreshValue)).toMatchObject({ sid: 'session-family-1', id: 'admin-1' });
  });

  it('keeps lastLoginAt updated on refresh so 45-day inactivity worker never disables active sliding sessions', async () => {
    mocks.settingFind.mockResolvedValue({
      value: { version: 1, accountType: 'ADMIN', lastLoginAt: '2026-10-01T00:00:00Z', passwordChangedAt: new Date().toISOString() },
    });
    const refresh = signRefreshToken({
      id: baseAdmin.id,
      username: baseAdmin.username,
      role: baseAdmin.role,
      tv: baseAdmin.tokenVersion,
      mfaGeneration: baseAdmin.mfaGeneration,
      sid: 'session-family-touch',
    });

    const res = await refreshPOST(
      new NextRequest('https://wifi.nxbctqg.net/api/auth/refresh', {
        method: 'POST',
        headers: { origin: 'https://wifi.nxbctqg.net', cookie: `${REFRESH_COOKIE_NAME}=${refresh}` },
      }),
    );
    expect(res.status).toBe(200);
    expect(mocks.settingUpsert).toHaveBeenCalledTimes(1);
  });

  it('rejects cross-site refresh, strict TCVN mode, disabled accounts, old tokenVersion, and old mfaGeneration', async () => {
    const validRefresh = signRefreshToken({
      id: baseAdmin.id,
      username: baseAdmin.username,
      role: baseAdmin.role,
      tv: baseAdmin.tokenVersion,
      mfaGeneration: baseAdmin.mfaGeneration,
      sid: 'sid-sec',
    });

    // Cross-site blocked with 403
    const crossSite = await refreshPOST(
      new NextRequest('https://wifi.nxbctqg.net/api/auth/refresh', {
        method: 'POST',
        headers: { origin: 'https://evil.invalid', 'sec-fetch-site': 'cross-site', cookie: `${REFRESH_COOKIE_NAME}=${validRefresh}` },
      }),
    );
    expect(crossSite.status).toBe(403);

    // Strict TCVN mode rejects refresh
    process.env.ADMIN_IDLE_TIMEOUT_ENABLED = 'true';
    const strictRes = await refreshPOST(
      new NextRequest('https://wifi.nxbctqg.net/api/auth/refresh', {
        method: 'POST',
        headers: { origin: 'https://wifi.nxbctqg.net', cookie: `${REFRESH_COOKIE_NAME}=${validRefresh}` },
      }),
    );
    expect(strictRes.status).toBe(401);
    process.env.ADMIN_IDLE_TIMEOUT_ENABLED = 'false';

    // Password reset / tokenVersion bump invalidates refresh token
    mocks.findAdmin.mockResolvedValueOnce({ ...baseAdmin, tokenVersion: 4 });
    expect(
      (
        await refreshPOST(
          new NextRequest('https://wifi.nxbctqg.net/api/auth/refresh', {
            method: 'POST',
            headers: { origin: 'https://wifi.nxbctqg.net', cookie: `${REFRESH_COOKIE_NAME}=${validRefresh}` },
          }),
        )
      ).status,
    ).toBe(401);

    // MFA regeneration invalidates refresh token
    mocks.findAdmin.mockResolvedValueOnce({ ...baseAdmin, mfaGeneration: 'gen-2' });
    expect(
      (
        await refreshPOST(
          new NextRequest('https://wifi.nxbctqg.net/api/auth/refresh', {
            method: 'POST',
            headers: { origin: 'https://wifi.nxbctqg.net', cookie: `${REFRESH_COOKIE_NAME}=${validRefresh}` },
          }),
        )
      ).status,
    ).toBe(401);

    // Disabled admin invalidates refresh token
    mocks.findAdmin.mockResolvedValueOnce({ ...baseAdmin, disabled: true });
    expect(
      (
        await refreshPOST(
          new NextRequest('https://wifi.nxbctqg.net/api/auth/refresh', {
            method: 'POST',
            headers: { origin: 'https://wifi.nxbctqg.net', cookie: `${REFRESH_COOKIE_NAME}=${validRefresh}` },
          }),
        )
      ).status,
    ).toBe(401);
  });

  it('revokes the entire sliding session family on explicit logout and clears both cookies', async () => {
    const oldRefresh = signRefreshToken({
      id: baseAdmin.id,
      username: baseAdmin.username,
      role: baseAdmin.role,
      tv: baseAdmin.tokenVersion,
      mfaGeneration: baseAdmin.mfaGeneration,
      sid: 'sid-logout',
    });
    const newerRefresh = signRefreshToken({
      id: baseAdmin.id,
      username: baseAdmin.username,
      role: baseAdmin.role,
      tv: baseAdmin.tokenVersion,
      mfaGeneration: baseAdmin.mfaGeneration,
      sid: 'sid-logout',
    });
    const access = signToken({ id: baseAdmin.id, username: baseAdmin.username, role: baseAdmin.role, tv: baseAdmin.tokenVersion });

    const logoutRes = await logoutPOST(
      new NextRequest('https://wifi.nxbctqg.net/api/auth/logout', {
        method: 'POST',
        headers: {
          origin: 'https://wifi.nxbctqg.net',
          cookie: `token=${access}; ${REFRESH_COOKIE_NAME}=${newerRefresh}`,
        },
      }),
    );
    expect(logoutRes.status).toBe(200);
    const clearedCookies = logoutRes.headers.getSetCookie().join('; ');
    expect(clearedCookies).toContain('token=;');
    expect(clearedCookies).toContain(`${REFRESH_COOKIE_NAME}=;`);

    // Both the latest AND an earlier slid refresh token from the same family must be rejected
    for (const candidate of [newerRefresh, oldRefresh]) {
      const attempt = await refreshPOST(
        new NextRequest('https://wifi.nxbctqg.net/api/auth/refresh', {
          method: 'POST',
          headers: { origin: 'https://wifi.nxbctqg.net', cookie: `${REFRESH_COOKIE_NAME}=${candidate}` },
        }),
      );
      expect(attempt.status).toBe(401);
    }
  });

  it('transparently refreshes expired access JWTs on the client and deduplicates concurrent 401s', async () => {
    const expiredJwt = jwt.sign({ id: 'admin-1', exp: Math.floor(Date.now() / 1000) - 60 }, 'secret');
    const freshJwt = jwt.sign({ id: 'admin-1', exp: Math.floor(Date.now() / 1000) + 28800 }, 'secret');
    expect(isJwtKnownExpired(expiredJwt)).toBe(true);
    expect(isJwtKnownExpired(freshJwt)).toBe(false);
    expect(isJwtKnownExpired('opaque-test-token')).toBe(false);

    const storage = new Map<string, string>([['token', 'stale-server-rejected-token']]);
    const dispatched: string[] = [];
    vi.stubGlobal('window', {
      location: { origin: 'https://wifi.nxbctqg.net' },
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => { storage.set(k, v); },
        removeItem: (k: string) => { storage.delete(k); },
      },
      dispatchEvent: (ev: Event) => {
        dispatched.push(ev.type);
        return true;
      },
    });

    let refreshCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/auth/refresh')) {
        refreshCalls++;
        await new Promise(resolve => setTimeout(resolve, 10));
        return new Response(
          JSON.stringify({
            success: true,
            data: { token: freshJwt, username: 'admin', role: 'SUPERADMIN', permissions: {}, idleTimeoutSeconds: 0, persistentSession: true },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      const auth = new Headers(init?.headers).get('Authorization');
      if (auth === `Bearer ${freshJwt}`) {
        return new Response(JSON.stringify({ success: true, data: { ok: true } }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: false, error: 'expired' }), { status: 401 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Two concurrent requests hit 401 -> only ONE /api/auth/refresh call -> both succeed with freshJwt
    const [r1, r2] = await Promise.all([
      api.get<{ success: boolean; data: { ok: boolean } }>('/api/dashboard'),
      authenticatedFetch('/api/unifi/clients').then(r => r.json()),
    ]);
    expect(refreshCalls).toBe(1);
    expect(r1).toEqual({ success: true, data: { ok: true } });
    expect(r2).toEqual({ success: true, data: { ok: true } });
    expect(storage.get('token')).toBe(freshJwt);
    expect(dispatched).toContain('auth:refreshed');
  });

  it('does not auto-refresh when the server enforces SESSION_IDLE_TIMEOUT', async () => {
    const storage = new Map<string, string>([['token', 'active-token']]);
    const dispatched: string[] = [];
    vi.stubGlobal('window', {
      location: { origin: 'https://wifi.nxbctqg.net' },
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => { storage.set(k, v); },
        removeItem: (k: string) => { storage.delete(k); },
      },
      dispatchEvent: (ev: Event) => {
        dispatched.push(ev.type);
        return true;
      },
    });
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ success: false, code: 'SESSION_IDLE_TIMEOUT', error: 'idle' }), { status: 401 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await authenticatedFetch('/api/dashboard');
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage.has('token')).toBe(false);
    expect(dispatched).toContain('auth:unauthorized');
  });
});
