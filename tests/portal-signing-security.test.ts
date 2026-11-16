import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { signToken, verifyToken } from '@/lib/auth';
import { readPortalSessionId, resolvePortalRuntime } from '@/lib/attendance/runtime';

const validSecret = 'test-only-portal-signing-key-at-least-32-bytes';
const context = { device: 'mobile', ssid: 'Office', apMac: '', mac: 'aa:bb:cc:dd:ee:ff', unifiSite: '', attendanceSessionId: '', templateId: '', revisionId: '', campaignId: '' };
function signedPortal(secret: string) {
  const payload = Buffer.from(JSON.stringify(context)).toString('base64url');
  return `portal.${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
}
const db = {
  attendanceSession: { findMany: async () => [] },
  campaign: { findMany: async () => [], findFirst: async () => null },
  template: { findFirst: async () => null },
  systemSetting: { findUnique: async () => null },
};
afterEach(() => vi.unstubAllEnvs());
describe('shared admin and Portal signing configuration', () => {
  it.each([undefined, '', '   ', 'change-me-in-production', 'short-key'])('fails closed for invalid configuration %s', async secret => {
    vi.stubEnv('JWT_SECRET', validSecret);
    const admin = signToken({ id: 'admin' });
    vi.stubEnv('JWT_SECRET', secret);
    expect(() => signToken({ id: 'admin' })).toThrow(/JWT_SECRET/);
    expect(verifyToken(admin)).toBeNull();
    expect(readPortalSessionId(signedPortal(secret || 'change-me-in-production'))).toBeNull();
    await expect(resolvePortalRuntime(db as any, { ssid: 'Office', mac: context.mac })).rejects.toThrow(/JWT_SECRET/);
  });
  it('validates configured signatures and invalidates both token types after rotation', () => {
    vi.stubEnv('JWT_SECRET', validSecret);
    const admin = signToken({ id: 'admin' });
    const portal = signedPortal(validSecret);
    expect(verifyToken(admin)?.id).toBe('admin');
    expect(readPortalSessionId(portal)).toEqual(context);
    vi.stubEnv('JWT_SECRET', 'rotated-test-only-signing-key-at-least-32-bytes');
    expect(verifyToken(admin)).toBeNull();
    expect(readPortalSessionId(portal)).toBeNull();
  });
});
