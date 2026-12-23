import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { withLease } from '@/lib/monitor/core';

export const ADMIN_LIFECYCLE_PREFIX = 'admin:lifecycle:';
export const ADMIN_PASSWORD_MIN_LENGTH_NO_MFA = 14;
export const ADMIN_PASSWORD_MIN_LENGTH_MFA = 12;
export const ADMIN_PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_HISTORY_LIMIT = 5;

const COMMON_WEAK_PASSWORDS = new Set([
  'admin123',
  'admin1234',
  'admin123456',
  'administrator',
  'password123',
  'password1234',
  'qwerty123456',
  '123456789012',
  'changeme1234',
  'wifimarketing',
]);

export interface AdminLifecycleRecord {
  version: 1;
  accountType: 'ADMIN' | 'OPERATOR' | 'TECHNICAL';
  department?: string;
  ownerManager?: string;
  activatedAt?: string;
  trackingStartedAt?: string;
  disabledAt?: string | null;
  lastLoginAt?: string | null;
  passwordChangedAt?: string | null;
  mustChangePassword?: boolean;
  passwordHistory?: string[];
}

export const lifecycleKey = (adminId: string) => `${ADMIN_LIFECYCLE_PREFIX}${adminId}`;

export function passwordMaxAgeDays(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.ADMIN_PASSWORD_MAX_AGE_DAYS);
  return Number.isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : 60;
}

export function inactiveDisableDays(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.ADMIN_INACTIVE_DAYS);
  return Number.isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : 45;
}

export function passwordExpiryEnforced(env: Record<string, string | undefined> = process.env): boolean {
  return env.ADMIN_PASSWORD_EXPIRY_ENFORCE !== 'false';
}

export function mfaEnforcedForRequest(
  role: string,
  viaInternet: boolean,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.ADMIN_MFA_ENABLED === 'false') return false;
  if (env.ADMIN_MFA_ENFORCE === 'false') return false;
  if (env.ADMIN_MFA_ENFORCE === 'true') return true;
  // Default TCVN 14423:2026 4.6.2.4: require MFA for Internet access immediately.
  return viaInternet && ['SUPERADMIN', 'OPERATOR', 'EDITOR'].includes(role);
}

/**
 * TCVN 14423:2026 4.6.2.2:
 * - Without MFA: minimum 14 characters, lowercase + uppercase + digit + special character.
 * - With MFA: minimum 12 characters (>= 8 required by TCVN), lowercase + uppercase + digit + special character.
 */
export function validatePasswordStrength(
  password: unknown,
  options: { username?: string; mfaEnabled?: boolean } = {},
): string | null {
  if (typeof password !== 'string' || !password) {
    return 'Mật khẩu không được để trống.';
  }
  const minLen = options.mfaEnabled ? ADMIN_PASSWORD_MIN_LENGTH_MFA : ADMIN_PASSWORD_MIN_LENGTH_NO_MFA;
  if (password.length < minLen || password.length > ADMIN_PASSWORD_MAX_LENGTH) {
    return options.mfaEnabled
      ? `Mật khẩu cần từ ${minLen} đến ${ADMIN_PASSWORD_MAX_LENGTH} ký tự.`
      : `Mật khẩu cần từ ${minLen} đến ${ADMIN_PASSWORD_MAX_LENGTH} ký tự (tối thiểu 14 ký tự khi chưa bật MFA).`;
  }
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^a-zA-Z0-9\s]/.test(password);
  if (!hasLower || !hasUpper || !hasDigit || !hasSpecial) {
    return 'Mật khẩu phải bao gồm chữ thường, chữ hoa, chữ số và ký tự đặc biệt.';
  }
  const normalized = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(normalized)) {
    return 'Mật khẩu quá phổ biến, vui lòng chọn mật khẩu khác.';
  }
  const uname = (options.username || '').trim().toLowerCase();
  if (uname.length >= 3 && normalized.includes(uname)) {
    return 'Mật khẩu không được chứa tên đăng nhập.';
  }
  return null;
}

export function defaultAccountTypeForRole(role: string): 'ADMIN' | 'OPERATOR' {
  return role === 'SUPERADMIN' ? 'ADMIN' : 'OPERATOR';
}

export function normalizeLifecycle(
  raw: unknown,
  fallback?: { role?: string; createdAt?: Date | string; disabled?: boolean },
): AdminLifecycleRecord {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const accountType =
    obj.accountType === 'ADMIN' || obj.accountType === 'OPERATOR' || obj.accountType === 'TECHNICAL'
      ? obj.accountType
      : defaultAccountTypeForRole(fallback?.role || 'OPERATOR');
  const createdIso = fallback?.createdAt ? new Date(fallback.createdAt).toISOString() : undefined;
  return {
    version: 1,
    accountType,
    department: typeof obj.department === 'string' && obj.department.trim() ? obj.department.trim().slice(0, 120) : undefined,
    ownerManager: typeof obj.ownerManager === 'string' && obj.ownerManager.trim() ? obj.ownerManager.trim().slice(0, 120) : undefined,
    activatedAt: typeof obj.activatedAt === 'string' ? obj.activatedAt : createdIso,
    trackingStartedAt: typeof obj.trackingStartedAt === 'string' ? obj.trackingStartedAt : undefined,
    disabledAt: typeof obj.disabledAt === 'string' ? obj.disabledAt : fallback?.disabled ? createdIso ?? null : null,
    lastLoginAt: typeof obj.lastLoginAt === 'string' ? obj.lastLoginAt : null,
    passwordChangedAt: typeof obj.passwordChangedAt === 'string' ? obj.passwordChangedAt : null,
    mustChangePassword: obj.mustChangePassword === true,
    passwordHistory: Array.isArray(obj.passwordHistory)
      ? obj.passwordHistory.filter((h): h is string => typeof h === 'string').slice(0, PASSWORD_HISTORY_LIMIT)
      : [],
  };
}

export async function readAdminLifecycle(
  adminId: string,
  fallback?: { role?: string; createdAt?: Date | string; disabled?: boolean },
  db: any = prisma,
): Promise<AdminLifecycleRecord> {
  try {
    const row = await db.systemSetting?.findUnique?.({ where: { key: lifecycleKey(adminId) } });
    return normalizeLifecycle(row?.value, fallback);
  } catch {
    return normalizeLifecycle(null, fallback);
  }
}

export async function readAdminLifecycleMap(
  admins: Array<{ id: string; role: string; createdAt?: Date | string; disabled: boolean }>,
  db: any = prisma,
): Promise<Map<string, AdminLifecycleRecord>> {
  const result = new Map<string, AdminLifecycleRecord>();
  if (!admins.length) return result;
  const keys = admins.map(a => lifecycleKey(a.id));
  const rows = (await db.systemSetting?.findMany?.({ where: { key: { in: keys } } }).catch(() => [])) || [];
  const byKey = new Map<string, unknown>(rows.map((r: { key: string; value: unknown }) => [r.key, r.value]));
  for (const a of admins) {
    result.set(a.id, normalizeLifecycle(byKey.get(lifecycleKey(a.id)), a));
  }
  return result;
}

export async function saveAdminLifecycle(
  adminId: string,
  record: AdminLifecycleRecord,
  db: any = prisma,
): Promise<void> {
  if (!db.systemSetting?.upsert) return;
  await db.systemSetting.upsert({
    where: { key: lifecycleKey(adminId) },
    create: { key: lifecycleKey(adminId), value: record },
    update: { value: record },
  });
}

export async function deleteAdminLifecycle(adminId: string, db: any = prisma): Promise<void> {
  if (!db.systemSetting?.deleteMany) return;
  await db.systemSetting.deleteMany({ where: { key: lifecycleKey(adminId) } });
}

export async function recordAdminLoginSuccess(
  adminId: string,
  role: string,
  now = new Date(),
  db: any = prisma,
): Promise<AdminLifecycleRecord> {
  const current = await readAdminLifecycle(adminId, { role }, db);
  const next: AdminLifecycleRecord = {
    ...current,
    lastLoginAt: now.toISOString(),
    // Initialize passwordChangedAt on first tracked login if absent so rotation age starts cleanly.
    passwordChangedAt: current.passwordChangedAt || now.toISOString(),
  };
  await saveAdminLifecycle(adminId, next, db).catch(() => {});
  return next;
}

export function isPasswordExpired(
  role: string,
  lifecycle: Pick<AdminLifecycleRecord, 'passwordChangedAt'>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!passwordExpiryEnforced(env)) return false;
  // TCVN 14423:2026 4.6.2.2b requires admin accounts to rotate password at least every 2 months (60 days).
  if (role !== 'SUPERADMIN' && role !== 'OPERATOR') return false;
  if (!lifecycle.passwordChangedAt) return false;
  const changedAt = Date.parse(lifecycle.passwordChangedAt);
  if (!Number.isFinite(changedAt)) return false;
  return now - changedAt >= passwordMaxAgeDays(env) * 86_400_000;
}

export async function passwordInHistory(
  plainPassword: string,
  currentHash: string,
  history: string[] = [],
): Promise<boolean> {
  const hashes = [currentHash, ...history.filter(h => h !== currentHash)].slice(0, PASSWORD_HISTORY_LIMIT);
  for (const hash of hashes) {
    if (await bcrypt.compare(plainPassword, hash)) return true;
  }
  return false;
}

export function isAccountInactive(
  account: { createdAt: Date | string; disabled: boolean },
  lifecycle: Pick<AdminLifecycleRecord, 'lastLoginAt' | 'trackingStartedAt'>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (account.disabled) return false;
  const referenceIso = lifecycle.lastLoginAt || lifecycle.trackingStartedAt || new Date(account.createdAt).toISOString();
  const refMs = Date.parse(referenceIso);
  if (!Number.isFinite(refMs)) return false;
  return now - refMs >= inactiveDisableDays(env) * 86_400_000;
}

/**
 * TCVN 14423:2026 4.6.2.3: Automatically disables accounts inactive for > 45 days.
 * Always preserves the last active SUPERADMIN to avoid locking out the entire platform.
 * For legacy accounts created before lifecycle tracking was deployed (no stored lifecycle row yet),
 * initializes trackingStartedAt on first pass so active production admins get a clean 45-day window.
 */
export async function disableInactiveAdmins(
  now = new Date(),
  env: Record<string, string | undefined> = process.env,
  db: any = prisma,
): Promise<string[]> {
  if (env.ADMIN_INACTIVE_AUTO_DISABLE === 'false') return [];
  const admins = await db.admin.findMany({
    where: { disabled: false },
    select: { id: true, username: true, role: true, createdAt: true, disabled: true },
    orderBy: { createdAt: 'asc' },
  });
  const keys = admins.map((a: { id: string }) => lifecycleKey(a.id));
  const rawRows = (await db.systemSetting?.findMany?.({ where: { key: { in: keys } } }).catch(() => [])) || [];
  const storedByKey = new Map<string, unknown>(rawRows.map((r: { key: string; value: unknown }) => [r.key, r.value]));
  let activeSuperadmins = admins.filter((a: any) => a.role === 'SUPERADMIN').length;
  const disabledUsernames: string[] = [];

  for (const account of admins) {
    const key = lifecycleKey(account.id);
    const hasStoredRecord = storedByKey.has(key);
    const lc = normalizeLifecycle(storedByKey.get(key), account);
    if (!hasStoredRecord) {
      // Seed baseline tracking start for legacy accounts so rollout does not lock out active admins retroactively.
      await saveAdminLifecycle(
        account.id,
        { ...lc, trackingStartedAt: now.toISOString() },
        db,
      ).catch(() => {});
      continue;
    }
    if (!isAccountInactive(account, lc, now.getTime(), env)) continue;
    if (account.role === 'SUPERADMIN' && activeSuperadmins <= 1) continue;

    await db.$transaction(async (tx: any) => {
      await tx.admin.update({
        where: { id: account.id },
        data: { disabled: true, tokenVersion: { increment: 1 } },
      });
      await saveAdminLifecycle(
        account.id,
        { ...lc, disabledAt: now.toISOString() },
        tx,
      );
      await tx.auditLog.create({
        data: {
          actorId: 'system',
          actorName: 'system:lifecycle',
          action: 'account.auto_disable_inactive',
          deviceId: account.username,
          before: { username: account.username, role: account.role, disabled: false, lastLoginAt: lc.lastLoginAt },
          after: {
            username: account.username,
            role: account.role,
            disabled: true,
            inactiveThresholdDays: inactiveDisableDays(env),
            disabledAt: now.toISOString(),
          },
          status: 'verified',
        },
      });
    });

    if (account.role === 'SUPERADMIN') activeSuperadmins -= 1;
    disabledUsernames.push(account.username);
  }
  return disabledUsernames;
}

let lifecycleWorkerStarted = false;
export function startAdminLifecycleWorker(intervalMs = 6 * 60 * 60 * 1000) {
  if (lifecycleWorkerStarted) return;
  lifecycleWorkerStarted = true;
  const run = async () => {
    try {
      await withLease(
        redis,
        'admin:lifecycle:inactive:lease',
        async () => {
          const disabled = await disableInactiveAdmins();
          if (disabled.length) {
            console.log(`[admin-lifecycle] Auto-disabled inactive accounts (>45d): ${disabled.join(', ')}`);
          }
        },
        60_000,
      );
    } catch (error) {
      console.warn('[admin-lifecycle] Inactivity check notice:', error instanceof Error ? error.message : error);
    }
    setTimeout(run, intervalMs);
  };
  setTimeout(run, 60_000);
}
