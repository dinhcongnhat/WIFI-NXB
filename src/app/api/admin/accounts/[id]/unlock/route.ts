import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { AccessError, getIdentity, withPermission } from '@/lib/api-access';
import { adminLoginSource, clearAdminLockoutsForUser } from '@/lib/auth-rate-limit';
import { readAdminLifecycle, saveAdminLifecycle } from '@/lib/admin-lifecycle';

export const dynamic = 'force-dynamic';

/**
 * TCVN 14423:2026 4.5.2.2b: Audited emergency unlock for locked/disabled accounts (Superadmin only).
 */
export const POST = withPermission('admin', async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const actor = await getIdentity(req);
  let body: { enableAccount?: boolean; reason?: string } = {};
  try {
    body = await req.json();
  } catch {}

  const target = await prisma.admin.findUnique({
    where: { id },
    select: { id: true, username: true, role: true, disabled: true, createdAt: true },
  });
  if (!target) throw new AccessError(404, 'Tài khoản không tồn tại.');

  const clearedKeys = await clearAdminLockoutsForUser(target.username, redis as any);
  const reenabled = body.enableAccount === true && target.disabled;
  const sourceIp = adminLoginSource(req);
  const targetHost = req.headers.get('x-portal-authority') || req.headers.get('host') || 'wifi.nxbctqg.net';
  const nowIso = new Date().toISOString();

  await prisma.$transaction(async tx => {
    if (reenabled) {
      await tx.admin.update({ where: { id: target.id }, data: { disabled: false } });
      const lc = await readAdminLifecycle(target.id, target, tx);
      await saveAdminLifecycle(target.id, { ...lc, disabledAt: null, lastLoginAt: nowIso }, tx);
    }
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        actorName: actor.username,
        action: 'account.emergency_unlock',
        deviceId: sourceIp,
        before: { id: target.id, username: target.username, disabled: target.disabled },
        after: {
          sourceIp,
          targetHost,
          targetAccount: target.username,
          occurredAt: nowIso,
          clearedLockKeys: clearedKeys,
          reenabled,
          reason: typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : undefined,
        },
        status: 'verified',
      },
    });
  });

  return NextResponse.json({
    success: true,
    data: { id: target.id, username: target.username, clearedLockKeys: clearedKeys, reenabled },
  });
});

