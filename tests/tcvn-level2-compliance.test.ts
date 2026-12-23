import { describe, expect, it, vi } from 'vitest';
import {
  disableInactiveAdmins,
  isAccountInactive,
  isPasswordExpired,
  mfaEnforcedForRequest,
  validatePasswordStrength,
} from '@/lib/admin-lifecycle';
import { idleTimeoutSecondsForRole, initSessionActivity, verifySessionActivity } from '@/lib/admin-session';
import { clearAdminLockoutsForUser, recordAdminLoginFailure } from '@/lib/auth-rate-limit';
import { parseCorazaAuditChunk } from '@/lib/monitor/waf-audit';

describe('TCVN 14423:2026 Level 2 software compliance controls', () => {
  it('4.6.2.2 enforces password complexity, 14-char without MFA and 12-char with MFA', () => {
    expect(validatePasswordStrength('Abcdef12345!@', { username: 'ops', mfaEnabled: false })).toMatch(/14/);
    expect(validatePasswordStrength('Abcdef12345!@', { username: 'ops', mfaEnabled: true })).toBeNull();
    expect(validatePasswordStrength('Abcdef123456!@', { username: 'ops', mfaEnabled: false })).toBeNull();
    expect(validatePasswordStrength('lowercaseonly123!', { username: 'ops', mfaEnabled: false })).toMatch(/chữ hoa/);
    expect(validatePasswordStrength('OpsUserPass#2026!', { username: 'opsuser', mfaEnabled: false })).toMatch(/tên đăng nhập/);
  });

  it('4.6.2.2b detects 60-day password expiration for admin/operator accounts', () => {
    const now = Date.parse('2026-12-17T00:00:00Z');
    expect(isPasswordExpired('SUPERADMIN', { passwordChangedAt: '2026-10-01T00:00:00Z' }, now)).toBe(true);
    expect(isPasswordExpired('SUPERADMIN', { passwordChangedAt: '2026-12-01T00:00:00Z' }, now)).toBe(false);
    expect(isPasswordExpired('EDITOR', { passwordChangedAt: '2026-01-01T00:00:00Z' }, now)).toBe(false);
  });

  it('4.6.2.3 detects and disables accounts inactive > 45 days while protecting last active SUPERADMIN', async () => {
    const now = new Date('2026-12-17T00:00:00Z');
    expect(isAccountInactive({ createdAt: '2026-09-01T00:00:00Z', disabled: false }, { lastLoginAt: '2026-10-15T00:00:00Z' }, now.getTime())).toBe(true);
    expect(isAccountInactive({ createdAt: '2026-09-01T00:00:00Z', disabled: false }, { lastLoginAt: '2026-12-01T00:00:00Z' }, now.getTime())).toBe(false);

    const updated: string[] = [];
    const audits: string[] = [];
    const fakeDb: any = {
      admin: {
        findMany: async () => [
          { id: 'sa1', username: 'admin', role: 'SUPERADMIN', createdAt: new Date('2026-04-01T00:00:00Z'), disabled: false },
          { id: 'op1', username: 'stale_op', role: 'OPERATOR', createdAt: new Date('2026-04-01T00:00:00Z'), disabled: false },
        ],
        update: async ({ where }: any) => { updated.push(where.id); },
      },
      systemSetting: {
        findMany: async () => [
          { key: 'admin:lifecycle:sa1', value: { version: 1, lastLoginAt: '2026-09-01T00:00:00Z' } },
          { key: 'admin:lifecycle:op1', value: { version: 1, lastLoginAt: '2026-09-01T00:00:00Z' } },
        ],
        upsert: async () => {},
      },
      auditLog: {
        create: async ({ data }: any) => { audits.push(data.action); },
      },
      $transaction: async (fn: any) => fn(fakeDb),
    };

    const disabled = await disableInactiveAdmins(now, {}, fakeDb);
    expect(disabled).toEqual(['stale_op']);
    expect(updated).toEqual(['op1']);
    expect(audits).toEqual(['account.auto_disable_inactive']);

    // Legacy accounts without a prior lifecycle record get baseline trackingStartedAt seeded instead of retroactive lockout.
    const seeded: any[] = [];
    const legacyDb: any = {
      admin: {
        findMany: async () => [
          { id: 'legacy1', username: 'legacy_op', role: 'OPERATOR', createdAt: new Date('2026-04-01T00:00:00Z'), disabled: false },
        ],
        update: async () => { throw new Error('must not disable legacy account on first baseline pass'); },
      },
      systemSetting: {
        findMany: async () => [],
        upsert: async ({ create }: any) => { seeded.push(create); },
      },
      auditLog: { create: async () => {} },
      $transaction: async (fn: any) => fn(legacyDb),
    };
    const legacyDisabled = await disableInactiveAdmins(now, {}, legacyDb);
    expect(legacyDisabled).toEqual([]);
    expect(seeded).toHaveLength(1);
    expect(seeded[0].value.trackingStartedAt).toBe(now.toISOString());
  });

  it('4.6.2.4 enforces MFA for Internet access and global ADMIN_MFA_ENFORCE=true', () => {
    expect(mfaEnforcedForRequest('SUPERADMIN', true, {})).toBe(true);
    expect(mfaEnforcedForRequest('OPERATOR', false, {})).toBe(false);
    expect(mfaEnforcedForRequest('OPERATOR', false, { ADMIN_MFA_ENFORCE: 'true' })).toBe(true);
  });

  it('4.5.2.2a enforces 5m admin and 15m editor idle session timeout', async () => {
    expect(idleTimeoutSecondsForRole('SUPERADMIN', {})).toBe(300);
    expect(idleTimeoutSecondsForRole('OPERATOR', {})).toBe(300);
    expect(idleTimeoutSecondsForRole('EDITOR', {})).toBe(900);

    const store = new Map<string, string>();
    const fakeRedis: any = {
      set: async (k: string, v: string) => { store.set(k, v); return 'OK'; },
      exists: async (k: string) => (store.has(k) ? 1 : 0),
    };
    await initSessionActivity('tok-1', 'SUPERADMIN', undefined, fakeRedis);
    expect(await verifySessionActivity('tok-1', 'SUPERADMIN', { passive: true }, fakeRedis)).toBe('active');
    // Simulate idle key expiry while tracked key still exists
    for (const k of Array.from(store.keys())) {
      if (k.startsWith('auth:idle:v1:')) store.delete(k);
    }
    expect(await verifySessionActivity('tok-1', 'SUPERADMIN', {}, fakeRedis)).toBe('idle-expired');
  });

  it('4.5.2.2b clears lockout keys strictly for the target user on emergency unlock', async () => {
    const sets = new Map<string, Set<string>>();
    const deleted: string[] = [];
    const fakeRedis: any = {
      eval: async () => [5, 180000],
      sadd: async (k: string, ...m: string[]) => {
        if (!sets.has(k)) sets.set(k, new Set());
        for (const item of m) sets.get(k)!.add(item);
      },
      pexpire: async () => 1,
      smembers: async (k: string) => Array.from(sets.get(k) || []),
      del: async (...keys: string[]) => { deleted.push(...keys); return keys.length; },
    };
    await recordAdminLoginFailure('alice', '203.0.113.5', fakeRedis);
    await recordAdminLoginFailure('bob', '198.51.100.9', fakeRedis);
    await clearAdminLockoutsForUser('alice', fakeRedis);
    expect(deleted.some(k => k.includes('auth:lockout:v1:lock:'))).toBe(true);
    // Bob's indexed lockout keys must remain untouched
    const bobKeys = Array.from(sets.values())[1];
    for (const k of bobKeys) expect(deleted).not.toContain(k);
  });

  it('4.8.2.1a parses Coraza WAF audit transactions into 6-field security alerts', () => {
    const sample = `--tx123-A--
[2026/12/12 15:10:20] wUAoNKzemoBTBNbU 103.238.68.10 0 0
--tx123-B--
GET /wifi?q=<script>alert(1)</script> HTTP/2.0
host: wifi.nxbctqg.net:8445
--tx123-H--
[client "103.238.68.10"] Coraza: Warning. XSS Attack Detected via libinjection [id "941100"] [msg "XSS Attack Detected via libinjection"] [severity "critical"] [tag "attack-xss"] [uri "/wifi?q=<script>alert(1)</script>"]
[client "103.238.68.10"] Coraza: Access denied (phase 2). Inbound Anomaly Score Exceeded [id "949110"] [msg "Inbound Anomaly Score Exceeded"] [tag "anomaly-evaluation"]
--tx123-Z--
`;
    const { alerts, consumedChars } = parseCorazaAuditChunk(sample);
    expect(consumedChars).toBeGreaterThan(0);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      transactionId: 'tx123',
      occurredAt: '2026-12-12T15:10:20Z',
      sourceIp: '103.238.68.10',
      device: 'Coraza WAF (wifi.nxbctqg.net)',
      alertName: 'Inbound Anomaly Score Exceeded',
      alertType: 'attack-xss',
      severity: 'crit',
      uri: '/wifi',
      blocked: true,
    });
  });
});
