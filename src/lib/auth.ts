import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { signingSecret } from '@/lib/signing-secret';

export const ADMIN_TOKEN_TTL_SECONDS = 8 * 60 * 60; // 8h session TTL (F-12)

export function signToken(payload: Record<string, unknown>): string {
  return jwt.sign({ ...payload, jti: randomUUID() }, signingSecret(), { expiresIn: ADMIN_TOKEN_TTL_SECONDS });
}

export function verifyToken(token: string): Record<string, unknown> | null {
  try {
    const payload = jwt.verify(token, signingSecret(), { algorithms: ['HS256'] }) as Record<string, unknown>;
    if (payload?.typ === 'refresh') return null;
    return payload;
  } catch {
    return null;
  }
}

export function getTokenFromRequest(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  return req.cookies.get('token')?.value || null;
}

export function authenticateRequest(req: NextRequest): Record<string, unknown> | null {
  const token = getTokenFromRequest(req);
  if (!token) return null;
  return verifyToken(token);
}
