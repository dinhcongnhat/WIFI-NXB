import { describe, expect, it } from 'vitest';
import { validateAccountChange, validateAccountDelete } from '@/lib/accounts';

const strong = 'StrongPass#2026!';

describe('administration account lifecycle', () => {
  it('prevents locking out the last enabled Superadmin', () => {
    const current = { id: 'one', role: 'SUPERADMIN', disabled: false };
    expect(() => validateAccountChange({ username: 'admin', role: 'OPERATOR', permissions: { monitor: 'view' }, disabled: false }, current, 1, 'other')).toThrow(/cuối cùng/);
    expect(() => validateAccountChange({ username: 'admin', role: 'SUPERADMIN', disabled: true }, current, 1, 'other')).toThrow(/cuối cùng/);
    expect(() => validateAccountChange({ username: 'admin', role: 'OPERATOR', permissions: { monitor: 'view' }, disabled: false }, current, 2, 'other')).not.toThrow();
    expect(() => validateAccountDelete(current, 1, 'other')).toThrow(/cuối cùng/);
    expect(() => validateAccountDelete(current, 2, 'other')).not.toThrow();
  });

  it('stops the signed-in Superadmin from demoting, disabling or deleting itself', () => {
    const self = { id: 'me', role: 'SUPERADMIN', disabled: false };
    expect(() => validateAccountChange({ username: 'admin', role: 'EDITOR', permissions: { media: 'edit' } }, self, 3, 'me')).toThrow(/tự/);
    expect(() => validateAccountChange({ username: 'admin', role: 'SUPERADMIN', disabled: true }, self, 3, 'me')).toThrow(/tự/);
    expect(() => validateAccountChange({ username: 'admin', role: 'SUPERADMIN', password: strong }, self, 1, 'me')).not.toThrow();
    expect(() => validateAccountDelete(self, 3, 'me')).toThrow(/đang đăng nhập/);
  });

  it('enforces TCVN 14423:2026 4.6.2.2 password complexity and length rules', () => {
    expect(() => validateAccountChange({ username: 'viewer', role: 'OPERATOR', permissions: { monitor: 'view' }, password: 'short' }, null, 1)).toThrow(/14/);
    expect(() => validateAccountChange({ username: 'viewer', role: 'OPERATOR', permissions: { monitor: 'view' }, password: 'long-password-example' }, null, 1)).toThrow(/chữ hoa/);
    expect(() => validateAccountChange({ username: 'viewer', role: 'OPERATOR', permissions: { monitor: 'view' }, password: 'ShortPass#12' }, { id: 'x', role: 'OPERATOR', disabled: false, mfaEnabled: true }, 1)).not.toThrow();
    expect(() => validateAccountChange({ username: 'viewer', role: 'OPERATOR', permissions: { monitor: 'view' }, password: '' }, { id: 'x', role: 'OPERATOR', disabled: false }, 1)).not.toThrow();
    expect(() => validateAccountChange({ username: 'viewer', role: 'ROOT', password: strong }, null, 1)).toThrow(/Vai trò/);
    expect(() => validateAccountChange({ username: 'viewer', role: 'ADMIN', password: strong }, null, 1)).toThrow(/Vai trò/);
  });

  it('stores only known feature grants and requires at least one for non-Superadmins', () => {
    expect(validateAccountChange({ username: 'giamsat', role: 'OPERATOR', password: strong, permissions: { monitor: 'view', accounts: 'edit', unifi: 'owner' } }, null, 1)).toEqual({ monitor: 'view' });
    expect(() => validateAccountChange({ username: 'giamsat', role: 'OPERATOR', password: strong, permissions: {} }, null, 1)).toThrow(/ít nhất một/);
    expect(validateAccountChange({ username: 'root2', role: 'SUPERADMIN', password: strong, permissions: { monitor: 'view' } }, null, 1)).toEqual({});
  });
});
