/** /api/auth/me identity for a test account kind: full Superadmin, or an operator with every feature read-only / editable. */
const FEATURES = ['dashboard', 'monitor', 'attendance', 'templates', 'campaigns', 'media', 'reports', 'unifi', 'mikrotik'];
export type TestAccount = 'SUPERADMIN' | 'VIEWER' | 'OPERATOR';
export function accountIdentity(kind: string) {
  if (kind === 'SUPERADMIN') return { role: 'SUPERADMIN', permissions: {} };
  const access = kind === 'VIEWER' ? 'view' : 'edit';
  return { role: 'OPERATOR', permissions: Object.fromEntries(FEATURES.map(feature => [feature, access])) };
}
