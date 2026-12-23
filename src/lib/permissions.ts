export type AdminRole = 'SUPERADMIN' | 'OPERATOR' | 'EDITOR';
/** Route level: read = view the route's feature, operate = edit it, admin = Superadmin only. */
export type Permission = 'read' | 'operate' | 'admin';
export type FeatureKey = 'dashboard' | 'monitor' | 'attendance' | 'templates' | 'campaigns' | 'media' | 'reports' | 'unifi' | 'mikrotik';
export type FeatureAccess = 'view' | 'edit';
export type FeaturePermissions = Partial<Record<FeatureKey, FeatureAccess>>;

export const ROLE_LABELS: Record<AdminRole, string> = { SUPERADMIN: 'Superadmin', OPERATOR: 'Giám sát/vận hành', EDITOR: 'Biên tập' };
export const FEATURES: { key: FeatureKey; label: string; description: string }[] = [
  { key: 'dashboard', label: 'Tổng quan', description: 'Số liệu tổng hợp truy cập và chiến dịch' },
  { key: 'monitor', label: 'Giám sát hệ thống', description: 'Sức khỏe thiết bị, cảnh báo, nhật ký' },
  { key: 'attendance', label: 'Điểm danh họp', description: 'Phiên họp, đăng ký, xuất danh sách' },
  { key: 'templates', label: 'Mẫu hiển thị', description: 'Thiết kế và xuất bản trang Portal' },
  { key: 'campaigns', label: 'Chiến dịch', description: 'Chiến dịch WiFi marketing' },
  { key: 'media', label: 'Thư viện', description: 'Ảnh, video dùng cho Portal' },
  { key: 'reports', label: 'Báo cáo', description: 'Báo cáo truy cập và người dùng WiFi' },
  { key: 'unifi', label: 'UniFi', description: 'Thiết bị, SSID, khách, tường lửa UniFi' },
  { key: 'mikrotik', label: 'MikroTik', description: 'Router, IP/DHCP, Hotspot, băng thông' },
];
const FEATURE_KEYS = new Set<string>(FEATURES.map(feature => feature.key));
/** Suggested ticks when a role is chosen; the Superadmin can change them per account. */
export const ROLE_PRESETS: Record<Exclude<AdminRole, 'SUPERADMIN'>, FeaturePermissions> = {
  OPERATOR: { dashboard: 'view', monitor: 'edit', unifi: 'edit', mikrotik: 'edit' },
  EDITOR: { dashboard: 'view', attendance: 'edit', templates: 'edit', campaigns: 'edit', media: 'edit', reports: 'view' },
};
export const ALL_FEATURES_EDIT: FeaturePermissions = Object.fromEntries(FEATURES.map(feature => [feature.key, 'edit'])) as FeaturePermissions;

export function isAdminRole(value: unknown): value is AdminRole { return typeof value === 'string' && Object.hasOwn(ROLE_LABELS, value); }
export function isFeatureKey(value: unknown): value is FeatureKey { return typeof value === 'string' && FEATURE_KEYS.has(value); }

/** Drops unknown features and values so stored JSON can never widen access. */
export function normalizePermissions(input: unknown): FeaturePermissions {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: FeaturePermissions = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (isFeatureKey(key) && (value === 'view' || value === 'edit')) result[key] = value;
  }
  return result;
}
export function effectivePermissions(role: unknown, permissions: unknown): FeaturePermissions {
  if (role === 'SUPERADMIN') return { ...ALL_FEATURES_EDIT };
  return isAdminRole(role) ? normalizePermissions(permissions) : {};
}
export function canAccessFeature(role: unknown, permissions: unknown, feature: FeatureKey, access: FeatureAccess = 'view'): boolean {
  const granted = effectivePermissions(role, permissions)[feature];
  return access === 'view' ? granted === 'view' || granted === 'edit' : granted === 'edit';
}

/** Feature that owns an API path. `view`/`edit` list features any one of which grants that access. */
interface ApiFeatureRule { prefix: string; view: FeatureKey[]; edit: FeatureKey[] }
const rule = (prefix: string, view: FeatureKey[], edit: FeatureKey[] = view): ApiFeatureRule => ({ prefix, view, edit });
const API_FEATURE_RULES: ApiFeatureRule[] = [
  rule('/api/dashboard', ['dashboard']),
  rule('/api/monitor', ['monitor']),
  // Attendance forms pick templates and campaigns.
  rule('/api/attendance', ['attendance']),
  rule('/api/templates', ['templates', 'campaigns', 'attendance'], ['templates']),
  rule('/api/campaigns', ['campaigns', 'attendance'], ['campaigns']),
  rule('/api/announcements', ['campaigns']),
  // Template and campaign editors embed the media picker and upload field.
  rule('/api/media/uploads', ['media', 'templates', 'campaigns']),
  rule('/api/upload', ['media', 'templates', 'campaigns']),
  rule('/api/reports', ['reports']),
  rule('/api/unifi', ['unifi']),
  rule('/api/mikrotik', ['mikrotik']),
  // Network pages read the saved connection list; changing it is Superadmin-only.
  rule('/api/network/connections', ['unifi', 'mikrotik'], []),
  rule('/api/network/client-context', ['unifi', 'mikrotik']),
];
/** Signed-in self-service endpoints that every active account may use. */
const SELF_SERVICE_PATHS = ['/api/auth/me', '/api/auth/mfa', '/api/auth/password'];
const matches = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
export function apiFeatureRule(pathname: string): { view: FeatureKey[]; edit: FeatureKey[] } | 'self' | null {
  if (SELF_SERVICE_PATHS.some(prefix => matches(pathname, prefix))) return 'self';
  return API_FEATURE_RULES.filter(entry => matches(pathname, entry.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0] ?? null;
}

/** Unmapped paths are Superadmin-only so a new route cannot open by default. */
export function hasPermission(role: unknown, permissions: unknown, level: Permission, pathname: string): boolean {
  if (!isAdminRole(role)) return false;
  if (role === 'SUPERADMIN') return true;
  if (level === 'admin') return false;
  const target = apiFeatureRule(pathname);
  if (target === 'self') return true;
  if (!target) return false;
  const access: FeatureAccess = level === 'operate' ? 'edit' : 'view';
  return target[access].some(feature => canAccessFeature(role, permissions, feature, access));
}

export function requiresAdminAction(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false;
  const data = input as Record<string,unknown>;
  const tokens = [data.action, data.command, data.path, data.resource].filter(v=>typeof v==='string').join('/').toLowerCase();
  return /(^|[\s/_.:-])(reboot|restart|upgrade|firmware|forget|restore|reset-wifi|reset-configuration|delete-device|backup|export|execute|script)([\s/_.:-]|$)/.test(tokens);
}
