import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth';
import { requestToken, revokeToken } from '@/lib/admin-session';

function sameOrigin(req: NextRequest): boolean {
  if (req.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const allowed = new Set([new URL(req.url).origin]);
  for (const value of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_API_URL]) { try { if (value) allowed.add(new URL(value).origin); } catch {} }
  return allowed.has(origin);
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ success: false, error: 'Nguồn yêu cầu không được phép.' }, { status: 403 });
  // Revoke server-side so a copied token stops working too, not only this browser's cookie.
  const token = requestToken(req);
  const payload = token ? verifyToken(token) : null;
  if (token && payload) await revokeToken(token, payload.exp);
  const response = NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.cookies.set('token', '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 0, path: '/' });
  return response;
}
