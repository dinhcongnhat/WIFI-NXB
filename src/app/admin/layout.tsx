'use client';

import { AuthProvider, useAuth } from '@/components/auth/AuthProvider';
import LoginForm from '@/components/auth/LoginForm';
import AdminSidebar from '@/components/admin/AdminSidebar';
import AdminHeader from '@/components/admin/AdminHeader';
import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { adminPageFor, canOpenAdminPage, firstAdminPage } from '@/components/admin/navigation';

function AdminContent({ children }: { children: React.ReactNode }) {
  const { token, loading, canOperate, role, permissions, mfaSetupRequired, passwordChangeRequired } = useAuth();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const pathname = usePathname();
  // A transformed ancestor collapses the fixed fullscreen CMS to this wrapper's height.
  const fullscreenCms = /^\/admin\/templates\/[^/]+\/builder\/?$/.test(pathname);
  const mustVisitSecurity = !loading && !!token && (mfaSetupRequired || passwordChangeRequired) && pathname !== '/admin/security';
  const allowed = pathname === '/admin/security' ? !!role : canOpenAdminPage(adminPageFor(pathname), role, permissions);
  const landing = role ? firstAdminPage(role, permissions) : undefined;
  // Accounts without the overview land on their first granted tab instead of a refusal.
  const redirectHome = !loading && !!token && !mustVisitSecurity && pathname === '/admin' && !allowed && !!landing;
  useEffect(() => {
    if (mustVisitSecurity) router.replace('/admin/security');
    else if (redirectHome && landing) router.replace(landing);
  }, [mustVisitSecurity, redirectHome, landing, router]);

  if (loading) {
    return <div className="admin-login admin-session-loading" role="status">Đang kiểm tra phiên đăng nhập…</div>;
  }
  if (!token) return <LoginForm />;
  if (mustVisitSecurity) return <div className="admin-login admin-session-loading" role="status">Chuyển tới trang bảo mật để hoàn tất xác thực…</div>;
  if (redirectHome) return <div className="admin-login admin-session-loading" role="status">Đang mở trang được cấp quyền…</div>;

  return (
    <div className="admin-shell" data-read-only={!canOperate || undefined}>
      <a className="admin-skip-link" href="#admin-main">Chuyển đến nội dung</a>
      <AdminSidebar open={sidebarOpen} onClose={closeSidebar} />
      <div className="admin-workspace">
        <AdminHeader onMenuClick={() => setSidebarOpen(true)} sidebarOpen={sidebarOpen} />
        <main id="admin-main" className="admin-main" tabIndex={-1}>
          {allowed && !canOperate && <p className="admin-readonly-notice">Chế độ chỉ xem. Tài khoản của bạn không có quyền thay đổi dữ liệu.</p>}
          {allowed ? <div key={pathname} className={fullscreenCms ? undefined : 'admin-tab-transition'}>
            {children}
          </div> : <p role="alert" className="admin-error">{role ? 'Tài khoản của bạn chưa được cấp quyền truy cập trang này. Liên hệ Superadmin nếu cần.' : 'Không tải được quyền truy cập. Vui lòng tải lại trang.'}</p>}
        </main>
      </div>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AuthProvider><AdminContent>{children}</AdminContent></AuthProvider>;
}
