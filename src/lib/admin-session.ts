import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { NextRequest, NextResponse } from 'next/server';
import { redis } from '@/lib/redis';
import { signingSecret } from '@/lib/signing-secret';

const MAX_SESSION_TTL_SECONDS = 8 * 60 * 60;
export const REFRESH_COOKIE_NAME = 'refresh_token';
export const DEFAULT_REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days sliding refresh window
export const MAX_REFRESH_TOKEN_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days hard ceiling

/** Raw admin JWT from the Authorization header or the session cookie. */
export function requestToken(req: NextRequest): string | null {
  const header = req.headers.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return req.cookies.get('token')?.value || null;
}

/** HttpOnly sliding refresh token scoped to /api/auth. */
export function requestRefreshToken(req: NextRequest): string | null {
  return req.cookies.get(REFRESH_COOKIE_NAME)?.value || null;
}

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const key = (token: string) => 'auth:revoked:v1:' + tokenHash(token);
const sessionFamilyKey = (sid: string) => 'auth:revoked-sid:v1:' + tokenHash(sid);
const idleKey = (token: string) => 'auth:idle:v1:' + tokenHash(token);
const trackedKey = (token: string) => 'auth:idle-tracked:v1:' + tokenHash(token);

/**
 * TCVN 14423:2026 4.5.2.2a & 4.12.2.4d:
 * - Administrative sessions (SUPERADMIN / OPERATOR): <= 5 minutes (300s) idle timeout.
 * - Operational/business sessions (EDITOR): <= 15 minutes (900s) idle timeout.
 */
export function idleTimeoutSecondsForRole(
  role: string,
  env: Record<string, string | undefined> = process.env,
): number {
  if (role === 'EDITOR') {
    const n = Number(env.EDITOR_IDLE_TIMEOUT_SECONDS);
    return Number.isFinite(n) && n >= 60 && n <= MAX_SESSION_TTL_SECONDS ? Math.floor(n) : 900;
  }
  const n = Number(env.ADMIN_IDLE_TIMEOUT_SECONDS);
  return Number.isFinite(n) && n >= 60 && n <= MAX_SESSION_TTL_SECONDS ? Math.floor(n) : 300;
}

export function idleTimeoutEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ADMIN_IDLE_TIMEOUT_ENABLED !== 'false';
}

/** Returns the active idle timeout in seconds, or 0 when idle timeout is disabled. */
export function effectiveIdleTimeoutSeconds(
  role: string,
  env: Record<string, string | undefined> = process.env,
): number {
  return idleTimeoutEnabled(env) ? idleTimeoutSecondsForRole(role, env) : 0;
}

/** Sliding refresh token TTL in seconds (default 30 days; 0 disables refresh tokens). */
export function refreshTokenTtlSeconds(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.ADMIN_REFRESH_TTL_SECONDS;
  if (raw !== undefined && raw.trim() !== '') {
    const n = Number(raw);
    if (n === 0) return 0;
    if (Number.isFinite(n) && n >= MAX_SESSION_TTL_SECONDS && n <= MAX_REFRESH_TOKEN_TTL_SECONDS) {
      return Math.floor(n);
    }
  }
  return DEFAULT_REFRESH_TOKEN_TTL_SECONDS;
}

/**
 * Persistent sliding sessions are active when idle auto-lock is disabled (unless explicitly turned off),
 * and automatically disabled in strict TCVN idle-lock mode (unless explicitly opted in).
 */
export function persistentSessionEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.ADMIN_PERSISTENT_SESSION_ENABLED === 'false') return false;
  if (refreshTokenTtlSeconds(env) <= 0) return false;
  if (env.ADMIN_PERSISTENT_SESSION_ENABLED === 'true') return true;
  return !idleTimeoutEnabled(env);
}

/** Effective session lifetime surfaced to the UI. */
export function sessionDurationSeconds(
  env: Record<string, string | undefined> = process.env,
): number {
  return persistentSessionEnabled(env) ? refreshTokenTtlSeconds(env) : MAX_SESSION_TTL_SECONDS;
}

/** Mints a dedicated refresh JWT (rejected by verifyToken so it can never be used as a Bearer access token). */
export function signRefreshToken(
  payload: Record<string, unknown>,
  env: Record<string, string | undefined> = process.env,
): string {
  const ttl = refreshTokenTtlSeconds(env);
  if (ttl <= 0) throw new Error('Refresh tokens are disabled');
  const sid = typeof payload.sid === 'string' && payload.sid ? payload.sid : randomUUID();
  return jwt.sign({ ...payload, sid, typ: 'refresh', jti: randomUUID() }, signingSecret(), {
    expiresIn: ttl,
  });
}

export function verifyRefreshToken(token: string): Record<string, unknown> | null {
  try {
    const payload = jwt.verify(token, signingSecret(), { algorithms: ['HS256'] }) as Record<string, unknown>;
    if (payload?.typ !== 'refresh' || typeof payload.id !== 'string') return null;
    return payload;
  } catch {
    return null;
  }
}

/** Shared CSRF / same-origin guard for cookie-bearing auth mutations (logout, refresh). */
export function sameOriginRequest(req: NextRequest): boolean {
  if (req.headers.get('sec-fetch-site') === 'cross-site') return false;
  const allowed = new Set<string>();
  try {
    allowed.add(new URL(req.url).origin);
  } catch {}
  for (const value of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_API_URL]) {
    try {
      if (value) allowed.add(new URL(value).origin);
    } catch {}
  }
  const proxyAuthority = req.headers.get('x-portal-authority');
  const proxyProto = req.headers.get('x-portal-proto');
  if (proxyAuthority && (proxyProto === 'https' || proxyProto === 'http') && req.headers.get('x-portal-proxy-token')) {
    try {
      allowed.add(new URL(`${proxyProto}://${proxyAuthority}`).origin);
    } catch {}
  }
  const origin = req.headers.get('origin');
  if (origin) return allowed.has(origin);
  const referer = req.headers.get('referer');
  if (referer) {
    try {
      return allowed.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  return true;
}

/** Sets access token cookie (8h) and optional HttpOnly sliding refresh cookie (30d, scoped to /api/auth). */
export function applySessionCookies(
  response: NextResponse,
  token: string,
  refreshToken?: string | null,
  env: Record<string, string | undefined> = process.env,
): void {
  const secure = process.env.NODE_ENV === 'production';
  response.cookies.set('token', token, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    maxAge: MAX_SESSION_TTL_SECONDS,
    path: '/',
  });
  if (refreshToken && persistentSessionEnabled(env)) {
    response.cookies.set(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      maxAge: refreshTokenTtlSeconds(env),
      path: '/api/auth',
    });
  } else {
    response.cookies.set(REFRESH_COOKIE_NAME, '', {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      maxAge: 0,
      path: '/api/auth',
    });
  }
}

/** Clears both access and refresh session cookies. */
export function clearSessionCookies(response: NextResponse): void {
  const secure = process.env.NODE_ENV === 'production';
  response.cookies.set('token', '', {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    maxAge: 0,
    path: '/',
  });
  response.cookies.set(REFRESH_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    maxAge: 0,
    path: '/api/auth',
  });
}

async function boundedRedis<T>(work: Promise<T>, timeoutMs = 300): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('timeout')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Denylists a logged-out token until it would have expired anyway. */
export async function revokeToken(token: string, exp: unknown): Promise<boolean> {
  const ttl = typeof exp === 'number' ? Math.ceil(exp - Date.now() / 1000) : 86400;
  if (ttl <= 0) return true;
  try {
    await boundedRedis(redis.set(key(token), '1', 'EX', ttl));
    await boundedRedis(redis.del(idleKey(token), trackedKey(token))).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/**
 * Fails open like the request rate limiter: a Redis outage must not lock every admin out.
 * Password resets and disabled accounts are revoked durably through Admin.tokenVersion instead.
 */
export async function tokenRevoked(token: string): Promise<boolean> {
  try {
    const found = await boundedRedis(redis.exists(key(token)));
    return found === 1;
  } catch {
    return false;
  }
}

/** Revokes an entire sliding refresh-session family (sid) on explicit logout or credential change. */
export async function revokeSessionFamily(
  sid: unknown,
  exp?: unknown,
  store: Pick<typeof redis, 'set'> = redis,
): Promise<boolean> {
  if (typeof sid !== 'string' || !sid) return true;
  const fallbackTtl = Math.max(MAX_SESSION_TTL_SECONDS, refreshTokenTtlSeconds());
  const ttl = typeof exp === 'number' ? Math.max(fallbackTtl, Math.ceil(exp - Date.now() / 1000)) : fallbackTtl;
  if (ttl <= 0) return true;
  try {
    await boundedRedis(store.set(sessionFamilyKey(sid), '1', 'EX', ttl));
    return true;
  } catch {
    return false;
  }
}

/** Fails open on Redis outage; durable revocation is backed by Admin.tokenVersion and Admin.disabled. */
export async function sessionFamilyRevoked(
  sid: unknown,
  store: Pick<typeof redis, 'exists'> = redis,
): Promise<boolean> {
  if (typeof sid !== 'string' || !sid) return false;
  try {
    const found = await boundedRedis(store.exists(sessionFamilyKey(sid)));
    return found === 1;
  } catch {
    return false;
  }
}

/** Marks a newly minted session as active for idle timeout tracking. */
export async function initSessionActivity(
  token: string,
  role: string,
  exp?: unknown,
  store: Pick<typeof redis, 'set'> = redis,
): Promise<void> {
  if (!idleTimeoutEnabled()) return;
  const idleTtl = idleTimeoutSecondsForRole(role);
  const fullTtl = typeof exp === 'number' ? Math.max(idleTtl, Math.ceil(exp - Date.now() / 1000)) : MAX_SESSION_TTL_SECONDS;
  try {
    await boundedRedis(
      Promise.all([
        store.set(trackedKey(token), '1', 'EX', fullTtl),
        store.set(idleKey(token), String(Date.now()), 'EX', idleTtl),
      ]),
    );
  } catch {}
}

/**
 * Verifies the session has not exceeded its idle timeout and refreshes the sliding TTL
 * on interactive requests. Background polls carrying `passive: true` check without extending.
 * Fails open if Redis is unavailable or if the token predates tracking.
 */
export async function verifySessionActivity(
  token: string,
  role: string,
  options: { passive?: boolean; exp?: unknown } = {},
  store: Pick<typeof redis, 'exists' | 'set'> = redis,
): Promise<'active' | 'idle-expired'> {
  if (!idleTimeoutEnabled()) return 'active';
  try {
    const [tracked, active] = await boundedRedis(
      Promise.all([store.exists(trackedKey(token)), store.exists(idleKey(token))]),
    );
    if (tracked !== 1) return 'active';
    if (active !== 1) {
      await revokeToken(token, options.exp).catch(() => {});
      return 'idle-expired';
    }
    if (!options.passive) {
      await boundedRedis(store.set(idleKey(token), String(Date.now()), 'EX', idleTimeoutSecondsForRole(role))).catch(() => {});
    }
    return 'active';
  } catch {
    return 'active';
  }
}
