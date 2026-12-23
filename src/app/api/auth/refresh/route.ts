import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { signToken } from '@/lib/auth';
import { effectivePermissions, isAdminRole } from '@/lib/permissions';
import {
  applySessionCookies,
  clearSessionCookies,
  effectiveIdleTimeoutSeconds,
  initSessionActivity,
  persistentSessionEnabled,
  requestRefreshToken,
  sameOriginRequest,
  sessionDurationSeconds,
  sessionFamilyRevoked,
  signRefreshToken,
  tokenRevoked,
  verifyRefreshToken,
} from '@/lib/admin-session';
import {
  isPasswordExpired,
  mfaEnforcedForRequest,
  readAdminLifecycle,
  recordAdminLoginSuccess,
} from '@/lib/admin-lifecycle';
import { isInternetEdgeRequest } from '@/lib/api-access';
import { withSourceRateLimit } from '@/lib/request-rate-limit';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'no-store' };
const LAST_LOGIN_TOUCH_INTERVAL_MS = 12 * 60 * 60 * 1000;

function unauthorized(message = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.') {
  const response = NextResponse.json({ success: false, error: message }, { status: 401, headers: noStore });
  clearSessionCookies(response);
  return response;
}

export const POST = withSourceRateLimit('portalWrite', async (req: NextRequest) => {
  if (!sameOriginRequest(req)) {
    return NextResponse.json(
      { success: false, error: 'Nguồn yêu cầu không được phép.' },
      { status: 403, headers: noStore },
    );
  }

  if (!persistentSessionEnabled()) {
    return unauthorized();
  }

  const refreshToken = requestRefreshToken(req);
  if (!refreshToken) {
    return unauthorized();
  }

  const payload = verifyRefreshToken(refreshToken);
  if (!payload || typeof payload.id !== 'string') {
    return unauthorized();
  }

  if (await tokenRevoked(refreshToken)) {
    return unauthorized();
  }

  const sid = typeof payload.sid === 'string' && payload.sid ? payload.sid : randomUUID();
  if (typeof payload.sid === 'string' && (await sessionFamilyRevoked(payload.sid))) {
    return unauthorized();
  }

  const account = await prisma.admin.findUnique({
    where: { id: payload.id },
    select: {
      id: true,
      username: true,
      role: true,
      permissions: true,
      disabled: true,
      mfaEnabled: true,
      mfaGeneration: true,
      tokenVersion: true,
      createdAt: true,
    },
  });

  if (!account || account.disabled || !isAdminRole(account.role)) {
    return unauthorized('Tài khoản không còn hiệu lực. Vui lòng đăng nhập lại.');
  }

  if ((typeof payload.tv === 'number' ? payload.tv : 1) !== (account.tokenVersion ?? 1)) {
    return unauthorized('Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.');
  }

  if (
    (account.mfaEnabled && !account.mfaGeneration) ||
    (account.mfaGeneration && payload.mfaGeneration !== account.mfaGeneration)
  ) {
    return unauthorized('Vui lòng xác thực hai bước để tiếp tục.');
  }

  // Keep lifecycle lastLoginAt fresh for active sliding sessions so the 45-day inactivity worker never disables active admins.
  let lifecycle = await readAdminLifecycle(account.id, {
    role: account.role,
    createdAt: account.createdAt,
    disabled: account.disabled,
  });
  const lastLoginMs = lifecycle.lastLoginAt ? Date.parse(lifecycle.lastLoginAt) : NaN;
  if (!Number.isFinite(lastLoginMs) || Date.now() - lastLoginMs >= LAST_LOGIN_TOUCH_INTERVAL_MS) {
    lifecycle = await recordAdminLoginSuccess(account.id, account.role);
  }

  const passwordExpired = isPasswordExpired(account.role, lifecycle);
  const passwordChangeRequired = lifecycle.mustChangePassword === true || passwordExpired;
  const mfaSetupRequired = !account.mfaEnabled && mfaEnforcedForRequest(account.role, isInternetEdgeRequest(req));

  const claims = {
    id: account.id,
    username: account.username,
    role: account.role,
    tv: account.tokenVersion,
    ...(account.mfaGeneration ? { mfaGeneration: account.mfaGeneration } : {}),
  };
  const token = signToken(claims);
  const nextRefreshToken = signRefreshToken({ ...claims, sid });
  await initSessionActivity(token, account.role);

  const response = NextResponse.json(
    {
      success: true,
      data: {
        token,
        username: account.username,
        role: account.role,
        permissions: effectivePermissions(account.role, account.permissions),
        mfaEnabled: account.mfaEnabled,
        mfaSetupRequired,
        passwordChangeRequired,
        passwordExpired,
        idleTimeoutSeconds: effectiveIdleTimeoutSeconds(account.role),
        persistentSession: persistentSessionEnabled(),
        sessionTtlSeconds: sessionDurationSeconds(),
      },
    },
    { headers: noStore },
  );

  applySessionCookies(response, token, nextRefreshToken);
  return response;
});
