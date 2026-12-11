import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { redis } from '@/lib/redis';
/** Raw admin JWT from the Authorization header or the session cookie. */
export function requestToken(req: NextRequest): string | null {
  const header = req.headers.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return req.cookies.get('token')?.value || null;
}
const key = (token: string) => 'auth:revoked:v1:' + createHash('sha256').update(token).digest('hex');
/** Denylists a logged-out token until it would have expired anyway. */
export async function revokeToken(token: string, exp: unknown): Promise<boolean> {
  const ttl = typeof exp === 'number' ? Math.ceil(exp - Date.now() / 1000) : 86400;
  if (ttl <= 0) return true;
  try { await redis.set(key(token), '1', 'EX', ttl); return true; } catch { return false; }
}
/**
 * Fails open like the request rate limiter: a Redis outage must not lock every admin out.
 * Password resets and disabled accounts are revoked durably through Admin.tokenVersion instead.
 */
export async function tokenRevoked(token: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const found = await Promise.race([redis.exists(key(token)), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('timeout')), 300); })]);
    return found === 1;
  } catch { return false; } finally { if (timer) clearTimeout(timer); }
}
