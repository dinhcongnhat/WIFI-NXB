import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { signToken } from '@/lib/auth';
import { AccessError, getIdentity, withPermission } from '@/lib/api-access';
import { adminLoginSource, consumeAdminLoginAttempt } from '@/lib/auth-rate-limit';
import {
  applySessionCookies,
  initSessionActivity,
  persistentSessionEnabled,
  requestRefreshToken,
  requestToken,
  revokeSessionFamily,
  revokeToken,
  signRefreshToken,
  verifyRefreshToken,
} from '@/lib/admin-session';
import {
  PASSWORD_HISTORY_LIMIT,
  passwordInHistory,
  readAdminLifecycle,
  saveAdminLifecycle,
  validatePasswordStrength,
} from '@/lib/admin-lifecycle';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'no-store' };

/**
 * Self-service password change (TCVN 14423:2026 4.6.2.2):
 * enforces complexity, 14-char non-MFA / 12-char MFA rule, 5-password history,
 * clears mustChangePassword and refreshes passwordChangedAt.
 */
export const POST = withPermission('read', async (req: NextRequest) => {
  const user = await getIdentity(req);
  const body = await req.json();
  if (!body || typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') {
    throw new AccessError(400, 'Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.');
  }
  const sourceIp = adminLoginSource(req);
  const budget = await consumeAdminLoginAttempt(user.username, sourceIp, redis, { prefix: 'auth:password:change:' });
  if (!budget.allowed) {
    return NextResponse.json(
      { success: false, error: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.' },
      { status: budget.unavailable ? 503 : 429, headers: { ...noStore, 'Retry-After': String(budget.retryAfter) } },
    );
  }

  const account = await prisma.admin.findUnique({ where: { id: user.id } });
  if (!account || account.disabled) throw new AccessError(401, 'Tài khoản không còn hiệu lực.');
  if (!(await bcrypt.compare(body.currentPassword, account.password))) {
    throw new AccessError(401, 'Mật khẩu hiện tại không chính xác.');
  }

  const strengthError = validatePasswordStrength(body.newPassword, {
    username: account.username,
    mfaEnabled: account.mfaEnabled,
  });
  if (strengthError) throw new AccessError(400, strengthError);

  const lifecycle = await readAdminLifecycle(account.id, {
    role: account.role,
    createdAt: account.createdAt,
    disabled: account.disabled,
  });
  if (await passwordInHistory(body.newPassword, account.password, lifecycle.passwordHistory)) {
    throw new AccessError(400, `Mật khẩu mới không được trùng với ${PASSWORD_HISTORY_LIMIT} mật khẩu gần nhất.`);
  }

  const nextHash = await bcrypt.hash(body.newPassword, 12);
  const nowIso = new Date().toISOString();
  const targetHost = req.headers.get('x-portal-authority') || req.headers.get('host') || 'wifi.nxbctqg.net';

  const updated = await prisma.$transaction(async tx => {
    const saved = await tx.admin.update({
      where: { id: account.id },
      data: { password: nextHash, tokenVersion: { increment: 1 } },
      select: { id: true, username: true, role: true, tokenVersion: true, mfaGeneration: true },
    });
    const nextHistory = [account.password, ...(lifecycle.passwordHistory || [])].slice(0, PASSWORD_HISTORY_LIMIT);
    await saveAdminLifecycle(
      account.id,
      {
        ...lifecycle,
        mustChangePassword: false,
        passwordChangedAt: nowIso,
        passwordHistory: nextHistory,
      },
      tx,
    );
    await tx.auditLog.create({
      data: {
        actorId: account.id,
        actorName: account.username,
        action: 'auth.password.change',
        deviceId: sourceIp,
        after: { sourceIp, targetHost, targetAccount: account.username, occurredAt: nowIso },
        status: 'verified',
      },
    });
    return saved;
  });

  const oldToken = requestToken(req);
  if (oldToken) await revokeToken(oldToken, undefined);
  const oldRefresh = requestRefreshToken(req);
  if (oldRefresh) {
    const oldRefreshPayload = verifyRefreshToken(oldRefresh);
    await revokeToken(oldRefresh, oldRefreshPayload?.exp);
    await revokeSessionFamily(oldRefreshPayload?.sid, oldRefreshPayload?.exp);
  }

  const claims = {
    id: updated.id,
    username: updated.username,
    role: updated.role,
    tv: updated.tokenVersion,
    ...(updated.mfaGeneration ? { mfaGeneration: updated.mfaGeneration } : {}),
  };
  const token = signToken(claims);
  const refreshToken = persistentSessionEnabled() ? signRefreshToken({ ...claims, sid: randomUUID() }) : null;
  await initSessionActivity(token, updated.role);

  const response = NextResponse.json(
    { success: true, data: { token, username: updated.username, role: updated.role, passwordChangedAt: nowIso } },
    { headers: noStore },
  );
  applySessionCookies(response, token, refreshToken);
  return response;
});

