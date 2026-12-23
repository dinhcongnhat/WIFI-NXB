import {
  Activity, BarChart3, Cable, Code2, FolderOpen, Globe, LayoutDashboard,
  Megaphone, Network, Palette, Radio, Router, Server, Settings, Shield,
  SlidersHorizontal, UserCheck, Users, Wifi, type LucideIcon,
} from 'lucide-react';
import { canAccessFeature, type AdminRole, type FeaturePermissions, type FeatureKey } from '@/lib/permissions';

export interface AdminNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  /** Feature checkbox that grants this page; pages without one are Superadmin-only unless `self`. */
  feature?: FeatureKey;
  /** Available to every signed-in account (own security settings). */
  self?: boolean;
}
export interface AdminNavGroup {
  id: string;
  label: string;
  icon?: LucideIcon;
  items: AdminNavItem[];
}

export const adminNavigation: AdminNavGroup[] = [
  { id: 'workspace', label: 'Điều hành', items: [
    { href: '/admin', label: 'Tổng quan', icon: LayoutDashboard, exact: true, feature: 'dashboard' },
    { href: '/admin/monitor', label: 'Giám sát hệ thống', icon: Activity, feature: 'monitor' },
    { href: '/admin/attendance', label: 'Điểm danh họp', icon: UserCheck, feature: 'attendance' },
    { href: '/admin/templates', label: 'Mẫu hiển thị', icon: Palette, feature: 'templates' },
    { href: '/admin/campaigns', label: 'Chiến dịch', icon: Megaphone, feature: 'campaigns' },
    { href: '/admin/media', label: 'Thư viện', icon: FolderOpen, feature: 'media' },
    { href: '/admin/reports', label: 'Báo cáo', icon: BarChart3, feature: 'reports' },
  ] },
  { id: 'unifi', label: 'UniFi', icon: Wifi, items: [
    { href: '/admin/unifi', label: 'Tổng quan UniFi', icon: Activity, exact: true, feature: 'unifi' },
    { href: '/admin/unifi/topology', label: 'Sơ đồ mạng', icon: Network, feature: 'unifi' },
    { href: '/admin/unifi/devices', label: 'Thiết bị', icon: Server, feature: 'unifi' },
    { href: '/admin/unifi/clients', label: 'Thiết bị khách', icon: Users, feature: 'unifi' },
    { href: '/admin/unifi/exempt-devices', label: 'Thiết bị miễn xác thực', icon: UserCheck, feature: 'unifi' },
    { href: '/admin/unifi/ssids', label: 'SSID / WiFi', icon: Radio, feature: 'unifi' },
    { href: '/admin/unifi/networks', label: 'Mạng', icon: Cable, feature: 'unifi' },
    { href: '/admin/unifi/firewall', label: 'Tường lửa', icon: Shield, feature: 'unifi' },
    { href: '/admin/unifi/manage', label: 'Quản lý thiết bị', icon: SlidersHorizontal, feature: 'unifi' },
    { href: '/admin/unifi/settings', label: 'Cấu hình UniFi', icon: Settings },
    { href: '/admin/unifi/raw', label: 'API nâng cao', icon: Code2 },
  ] },
  { id: 'mikrotik', label: 'MikroTik', icon: Router, items: [
    { href: '/admin/mikrotik', label: 'Tổng quan MikroTik', icon: Activity, exact: true, feature: 'mikrotik' },
    { href: '/admin/mikrotik/topology', label: 'Sơ đồ mạng', icon: Network, feature: 'mikrotik' },
    { href: '/admin/mikrotik/inventory', label: 'Thiết bị MikroTik', icon: Server },
    { href: '/admin/mikrotik/interfaces', label: 'Cổng kết nối', icon: Cable, feature: 'mikrotik' },
    { href: '/admin/mikrotik/ip', label: 'IP & DHCP', icon: Globe, feature: 'mikrotik' },
    { href: '/admin/mikrotik/firewall', label: 'Tường lửa', icon: Shield, feature: 'mikrotik' },
    { href: '/admin/mikrotik/hotspot', label: 'Hotspot', icon: Radio, feature: 'mikrotik' },
    { href: '/admin/mikrotik/queues', label: 'Quản lý băng thông', icon: SlidersHorizontal, feature: 'mikrotik' },
    { href: '/admin/mikrotik/manage', label: 'Quản lý router', icon: Server, feature: 'mikrotik' },
    { href: '/admin/mikrotik/raw', label: 'API nâng cao', icon: Code2 },
  ] },
  { id: 'settings', label: 'Quản trị', items: [
    { href: '/admin/security', label: 'Xác thực hai bước (2FA)', icon: Shield, exact: true, self: true },
    { href: '/admin/settings', label: 'Cài đặt hệ thống', icon: Settings, exact: true },
    { href: '/admin/settings/connections', label: 'Kết nối mạng', icon: Cable },
    { href: '/admin/settings/accounts', label: 'Tài khoản quản trị', icon: Users },
    { href: '/admin/settings/audit', label: 'Nhật ký kiểm toán', icon: Shield },
  ] },
];

export function currentAdminPage(pathname: string): string {
  return adminNavigation.flatMap(group => group.items)
    .filter(item => item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.label || 'Quản trị hệ thống';
}

export { ROLE_LABELS as roleLabels } from '@/lib/permissions';

/** Pages reachable outside the sidebar, mapped to the feature that owns them (unmapped = Superadmin-only). */
const EXTRA_PAGES: AdminNavItem[] = [{ href: '/admin/users', label: 'Người dùng WiFi', icon: Users }];
/** The navigation entry that owns a path (longest match), or undefined for unknown pages. */
export function adminPageFor(pathname: string): AdminNavItem | undefined {
  return [...adminNavigation.flatMap(group => group.items), ...EXTRA_PAGES]
    .filter(item => item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
}
export function canOpenAdminPage(item: AdminNavItem | undefined, role: AdminRole | null, permissions: FeaturePermissions, access: 'view' | 'edit' = 'view'): boolean {
  if (role === 'SUPERADMIN') return true;
  if (!item || !role) return false;
  if (item.self) return true;
  return !!item.feature && canAccessFeature(role, permissions, item.feature, access);
}
/** First sidebar page the account may open, for landing after login. */
export function firstAdminPage(role: AdminRole | null, permissions: FeaturePermissions): string | undefined {
  return adminNavigation.flatMap(group => group.items).find(item => !item.self && canOpenAdminPage(item, role, permissions))?.href;
}
