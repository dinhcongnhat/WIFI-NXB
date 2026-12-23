import { randomInt, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { signToken } from '@/lib/auth';
import { verifyAdminMfa } from '@/lib/admin-mfa';
import { redis } from '@/lib/redis';
import {
  acquireAdminLoginSlot,
  adminLoginLockRemaining,
  adminLoginSource,
  clearAdminLoginFailures,
  consumeAdminLoginAttempt,
  formatLockDuration,
  recordAdminLoginFailure,
} from '@/lib/auth-rate-limit';
import { effectivePermissions } from '@/lib/permissions';
import {
  applySessionCookies,
  effectiveIdleTimeoutSeconds,
  initSessionActivity,
  persistentSessionEnabled,
  sessionDurationSeconds,
  signRefreshToken,
} from '@/lib/admin-session';
import { isPasswordExpired, mfaEnforcedForRequest, recordAdminLoginSuccess } from '@/lib/admin-lifecycle';
import { isInternetEdgeRequest } from '@/lib/api-access';

const noStore = { 'Cache-Control': 'no-store' };
// Equalize failure latency across existing ($2a$10$/$2a$12$), disabled, and non-existent accounts (F-15).
const MIN_AUTH_FAILURE_MS = 420;
let dummyHash: Promise<string> | undefined;
const dummyPasswordHash = () => (dummyHash ??= bcrypt.hash('timing-equalizer-never-a-password', 12));
async function equalizeFailureTiming(startedAt: number) {
  if (process.env.NODE_ENV === 'test') return;
  const target = MIN_AUTH_FAILURE_MS + randomInt(0, 35);
  const remain = target - (Date.now() - startedAt);
  if (remain > 0) await new Promise(resolve => setTimeout(resolve, remain));
}
const unavailable = () =>
  NextResponse.json(
    { success: false, error: 'Hệ thống xác thực tạm thời không khả dụng. Vui lòng thử lại sau ít phút.' },
    { status: 503, headers: { ...noStore, 'Retry-After': '5' } },
  );
const locked = (seconds: number, first: boolean) =>
  NextResponse.json(
    {
      success: false,
      locked: true,
      retryAfter: seconds,
      error: first
        ? `Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau ${formatLockDuration(seconds)}.`
        : `Đăng nhập đang bị tạm khóa do nhập sai nhiều lần. Vui lòng thử lại sau ${formatLockDuration(seconds)}.`,
    },
    { status: 429, headers: { ...noStore, 'Retry-After': String(seconds) } },
  );

/** TCVN 14423:2026 4.8.2.1a: record 5-field access audit entry (source, target, targetAccount, time, action). */
async function recordAuthAudit(input: {
  actorId: string;
  actorName: string;
  action: string;
  sourceIp: string;
  targetHost: string;
  targetAccount: string;
  status: 'verified' | 'failed';
  error?: string;
  extra?: Record<string, unknown>;
}) {
  try {
    await (prisma as any).auditLog?.create?.({
      data: {
        actorId: input.actorId,
        actorName: input.actorName,
        action: input.action,
        deviceId: input.sourceIp,
        after: {
          sourceIp: input.sourceIp,
          targetHost: input.targetHost,
          targetAccount: input.targetAccount,
          occurredAt: new Date().toISOString(),
          ...(input.extra || {}),
        },
        status: input.status,
        ...(input.error ? { error: input.error } : {}),
      },
    });
  } catch {}
}

/** Counts the failure; answers with the new lock, or with the tries left before it. */
async function failed(
  username: string,
  source: string,
  targetHost: string,
  message: string,
  startedAt: number,
  action = 'auth.login.failed',
  actorId = 'anonymous',
) {
  const failure = await recordAdminLoginFailure(username, source, redis);
  if (!failure) return unavailable();
  await recordAuthAudit({
    actorId,
    actorName: username,
    action: failure.lockedFor > 0 ? 'auth.login.locked' : action,
    sourceIp: source,
    targetHost,
    targetAccount: username,
    status: 'failed',
    error: message,
    extra: { lockedForSeconds: failure.lockedFor, remainingAttempts: failure.remaining },
  });
  await equalizeFailureTiming(startedAt);
  if (failure.lockedFor > 0) return locked(failure.lockedFor, true);
  const warning = failure.remaining <= 3 ? ` Còn ${failure.remaining} lần thử trước khi bị tạm khóa.` : '';
  return NextResponse.json({ success: false, error: message + warning, remaining: failure.remaining }, { status: 401, headers: noStore });
}

export async function POST(req: NextRequest) {
  try {
    const { username, password, code } = await req.json();

    if (typeof username !== 'string' || !username.trim() || username.length > 128 || typeof password !== 'string' || !password || password.length > 1024) {
      return NextResponse.json({ success: false, error: 'Username and password required' }, { status: 400 });
    }

    const source = adminLoginSource(req);
    const targetHost = req.headers.get('x-portal-authority') || req.headers.get('host') || 'wifi.nxbctqg.net';
    const viaInternet = isInternetEdgeRequest(req);
    const release = await acquireAdminLoginSlot(username, source, redis);
    if (release === null) return unavailable();
    if (release === 'busy') {
      return NextResponse.json(
        { success: false, error: 'Đang xử lý một lần đăng nhập khác. Vui lòng thử lại sau giây lát.' },
        { status: 429, headers: { ...noStore, 'Retry-After': '2' } },
      );
    }
    try {
      return await verify(username, password, code, source, targetHost, viaInternet);
    } finally {
      await release();
    }
  } catch {
    console.error('Admin authentication failed');
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

async function verify(
  username: string,
  password: string,
  code: unknown,
  source: string,
  targetHost: string,
  viaInternet: boolean,
): Promise<NextResponse> {
  const startedAt = Date.now();
  const lock = await adminLoginLockRemaining(username, source, redis);
  if (lock === null) return unavailable();
  if (lock > 0) {
    await recordAuthAudit({
      actorId: 'anonymous',
      actorName: username,
      action: 'auth.login.locked',
      sourceIp: source,
      targetHost,
      targetAccount: username,
      status: 'failed',
      error: 'Tài khoản đang bị tạm khóa',
      extra: { retryAfterSeconds: lock },
    });
    return locked(lock, false);
  }
  // Strict per-IP spray budget (10/15m) + per-account budget (20/15m) back the per-pair lockout (F-10).
  const attempt = await consumeAdminLoginAttempt(username, source, redis, { accountLimit: 20, sourceLimit: 10 });
  if (!attempt.allowed) {
    if (!attempt.unavailable) {
      await recordAuthAudit({
        actorId: 'anonymous',
        actorName: username,
        action: 'auth.login.rate_limited',
        sourceIp: source,
        targetHost,
        targetAccount: username,
        status: 'failed',
        error: 'Vượt giới hạn tốc độ đăng nhập',
        extra: { retryAfterSeconds: attempt.retryAfter },
      });
    }
    return attempt.unavailable
      ? unavailable()
      : NextResponse.json(
          {
            success: false,
            locked: true,
            retryAfter: attempt.retryAfter,
            error: `Có quá nhiều lần đăng nhập. Vui lòng thử lại sau ${formatLockDuration(attempt.retryAfter)}.`,
          },
          { status: 429, headers: { ...noStore, 'Retry-After': String(attempt.retryAfter) } },
        );
  }

  const admin = await prisma.admin.findUnique({ where: { username } });
  const passwordMatches = await bcrypt.compare(password, admin && !admin.disabled ? admin.password : await dummyPasswordHash());
  if (!admin || admin.disabled || !passwordMatches) {
    return failed(
      username,
      source,
      targetHost,
      'Tên đăng nhập hoặc mật khẩu không chính xác.',
      startedAt,
      'auth.login.failed',
      admin?.id || 'anonymous',
    );
  }

  let mfaGeneration: string | undefined = admin.mfaGeneration ?? undefined;
  if (admin.mfaEnabled) {
    if (code === undefined) return NextResponse.json({ success: true, data: { mfaRequired: true } }, { headers: noStore });
    const verified = await verifyAdminMfa(admin.id, code, admin.mfaGeneration ?? undefined);
    if (!verified) return failed(username, source, targetHost, 'Mã xác minh không chính xác.', startedAt, 'auth.mfa.failed', admin.id);
    mfaGeneration = verified;
  } else if (code !== undefined) {
    // Never silently ignore an MFA code parameter when MFA is not enrolled (F-13).
    return NextResponse.json({ success: false, error: 'Tài khoản chưa bật xác thực hai bước.' }, { status: 400, headers: noStore });
  }

  // Transparently upgrade legacy bcrypt cost (<12) hashes on successful login (F-15).
  if (process.env.NODE_ENV !== 'test' && !/^\$2[aby]\$1[2-9]\$/.test(admin.password)) {
    try {
      const upgraded = await bcrypt.hash(password, 12);
      await prisma.admin.update({ where: { id: admin.id }, data: { password: upgraded } });
    } catch {}
  }

  await clearAdminLoginFailures(username, source, redis);
  const lifecycle = await recordAdminLoginSuccess(admin.id, admin.role);
  const passwordExpired = isPasswordExpired(admin.role, lifecycle);
  const passwordChangeRequired = lifecycle.mustChangePassword === true || passwordExpired;
  const mfaSetupRequired = !admin.mfaEnabled && mfaEnforcedForRequest(admin.role, viaInternet);

  const claims = {
    id: admin.id,
    username: admin.username,
    role: admin.role,
    tv: admin.tokenVersion,
    ...(mfaGeneration ? { mfaGeneration } : {}),
  };
  const token = signToken(claims);
  const persistent = persistentSessionEnabled();
  const refreshToken = persistent ? signRefreshToken({ ...claims, sid: randomUUID() }) : null;
  await initSessionActivity(token, admin.role);

  await recordAuthAudit({
    actorId: admin.id,
    actorName: admin.username,
    action: 'auth.login.success',
    sourceIp: source,
    targetHost,
    targetAccount: admin.username,
    status: 'verified',
    extra: { role: admin.role, mfaUsed: admin.mfaEnabled, viaInternet, mfaSetupRequired, passwordChangeRequired },
  });

  const response = NextResponse.json(
    {
      success: true,
      data: {
        token,
        username: admin.username,
        role: admin.role,
        permissions: effectivePermissions(admin.role, admin.permissions),
        mfaEnabled: admin.mfaEnabled,
        mfaSetupRequired,
        passwordChangeRequired,
        passwordExpired,
        idleTimeoutSeconds: effectiveIdleTimeoutSeconds(admin.role),
        persistentSession: persistent,
        sessionTtlSeconds: sessionDurationSeconds(),
      },
    },
    { headers: noStore },
  );

  applySessionCookies(response, token, refreshToken);

  return response;
}
