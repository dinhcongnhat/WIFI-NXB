import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth';
import {
  clearSessionCookies,
  requestRefreshToken,
  requestToken,
  revokeSessionFamily,
  revokeToken,
  sameOriginRequest,
  verifyRefreshToken,
} from '@/lib/admin-session';
import { adminLoginSource } from '@/lib/auth-rate-limit';
import { prisma } from '@/lib/prisma';

export async function POST(req: NextRequest) {
  if (!sameOriginRequest(req)) return NextResponse.json({ success: false, error: 'Nguồn yêu cầu không được phép.' }, { status: 403 });
  // Revoke both access token and sliding refresh family server-side so copied tokens stop working immediately.
  const token = requestToken(req);
  const payload = token ? verifyToken(token) : null;
  if (token && payload) {
    await revokeToken(token, payload.exp);
  }
  const refreshToken = requestRefreshToken(req);
  const refreshPayload = refreshToken ? verifyRefreshToken(refreshToken) : null;
  if (refreshToken && refreshPayload) {
    await revokeToken(refreshToken, refreshPayload.exp);
    await revokeSessionFamily(refreshPayload.sid, refreshPayload.exp);
  }
  const actor = payload || refreshPayload;
  if (actor) {
    const sourceIp = adminLoginSource(req);
    const targetHost = req.headers.get('x-portal-authority') || req.headers.get('host') || 'wifi.nxbctqg.net';
    const actorId = typeof actor.id === 'string' ? actor.id : 'unknown';
    const actorName = typeof actor.username === 'string' ? actor.username : actorId;
    await (prisma as any).auditLog?.create?.({
      data: {
        actorId,
        actorName,
        action: 'auth.logout',
        deviceId: sourceIp,
        after: { sourceIp, targetHost, targetAccount: actorName, occurredAt: new Date().toISOString() },
        status: 'verified',
      },
    }).catch(() => {});
  }
  const response = NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  clearSessionCookies(response);
  return response;
}
