import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withPermission, getIdentity, AccessError } from '@/lib/api-access';
import { validateAccountChange } from '@/lib/accounts';
import {
  PASSWORD_HISTORY_LIMIT,
  defaultAccountTypeForRole,
  isPasswordExpired,
  readAdminLifecycle,
  readAdminLifecycleMap,
  saveAdminLifecycle,
} from '@/lib/admin-lifecycle';

export const dynamic = 'force-dynamic';
const select = { id: true, username: true, role: true, permissions: true, disabled: true, mfaEnabled: true, createdAt: true };
const snapshot = (row: { id: string; username: string; role: string; permissions: Prisma.JsonValue; disabled: boolean }) => ({
  id: row.id,
  username: row.username,
  role: row.role,
  permissions: row.permissions as Prisma.InputJsonValue,
  disabled: row.disabled,
});

export const GET = withPermission('admin', async () => {
  const admins = await prisma.admin.findMany({ select, orderBy: { username: 'asc' } });
  const lifecycles = await readAdminLifecycleMap(admins);
  const data = admins.map(account => {
    const lc = lifecycles.get(account.id);
    return {
      ...account,
      accountType: lc?.accountType ?? defaultAccountTypeForRole(account.role),
      department: lc?.department ?? '',
      ownerManager: lc?.ownerManager ?? '',
      activatedAt: lc?.activatedAt ?? account.createdAt.toISOString(),
      disabledAt: lc?.disabledAt ?? null,
      lastLoginAt: lc?.lastLoginAt ?? null,
      passwordChangedAt: lc?.passwordChangedAt ?? null,
      mustChangePassword: lc?.mustChangePassword === true,
      passwordExpired: lc ? isPasswordExpired(account.role, lc) : false,
    };
  });
  return NextResponse.json({ success: true, data });
});

/** Creates an account, or updates it when `id` is given. Superadmin only. */
export const POST = withPermission('admin', async (req: NextRequest) => {
  const input = await req.json();
  const actor = await getIdentity(req);
  const password = input.password ? await bcrypt.hash(String(input.password), 12) : undefined;
  try {
    const saved = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-accounts'))`;
      const current = input.id ? await tx.admin.findUnique({ where: { id: input.id } }) : null;
      if (input.id && !current) throw new AccessError(404, 'Tài khoản không tồn tại.');
      const activeSuperadmins = await tx.admin.count({ where: { role: 'SUPERADMIN', disabled: false } });
      const permissions = validateAccountChange(input, current, activeSuperadmins, actor.id);
      const disabled = input.disabled === true;
      // A new password, disabled account, or role/permission change ends every session issued before the change (F-12).
      const roleOrPermChanged = !!current && (input.role !== current.role || JSON.stringify(permissions) !== JSON.stringify(current.permissions));
      const revoke = !!current && (!!password || (disabled && !current.disabled) || roleOrPermChanged);
      const data = {
        username: input.username,
        role: input.role,
        permissions,
        disabled,
        ...(password ? { password } : {}),
        ...(revoke ? { tokenVersion: { increment: 1 } } : {}),
      };
      const account = current
        ? await tx.admin.update({ where: { id: current.id }, data, select })
        : await tx.admin.create({ data: { username: input.username, role: input.role, permissions, disabled, password: password! }, select });

      const nowIso = new Date().toISOString();
      const prevLifecycle = current
        ? await readAdminLifecycle(current.id, { role: current.role, createdAt: current.createdAt, disabled: current.disabled }, tx)
        : null;
      const mustChangePassword =
        typeof input.mustChangePassword === 'boolean'
          ? input.mustChangePassword
          : !current
            ? true
            : password && current.id !== actor.id
              ? true
              : prevLifecycle?.mustChangePassword === true;
      const nextHistory = password && current?.password
        ? [current.password, ...(prevLifecycle?.passwordHistory || [])].slice(0, PASSWORD_HISTORY_LIMIT)
        : prevLifecycle?.passwordHistory || [];

      await saveAdminLifecycle(
        account.id,
        {
          version: 1,
          accountType: defaultAccountTypeForRole(account.role),
          department: typeof input.department === 'string' ? input.department.trim().slice(0, 120) || undefined : prevLifecycle?.department,
          ownerManager: typeof input.ownerManager === 'string' ? input.ownerManager.trim().slice(0, 120) || undefined : prevLifecycle?.ownerManager,
          activatedAt: prevLifecycle?.activatedAt || account.createdAt.toISOString(),
          disabledAt: disabled ? (current?.disabled ? prevLifecycle?.disabledAt || nowIso : nowIso) : null,
          lastLoginAt: prevLifecycle?.lastLoginAt ?? null,
          passwordChangedAt: password || !current ? nowIso : prevLifecycle?.passwordChangedAt ?? null,
          mustChangePassword,
          passwordHistory: nextHistory,
        },
        tx,
      );

      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorName: actor.username,
          action: current ? 'account.update' : 'account.create',
          before: current ? snapshot(current) : undefined,
          after: { ...snapshot(account), passwordChanged: !!password, mustChangePassword },
          status: 'verified',
        },
      });
      return account;
    });
    return NextResponse.json({ success: true, data: saved });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') throw new AccessError(409, 'Tên đăng nhập đã tồn tại.');
    throw error;
  }
});
