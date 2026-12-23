'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';
import { usePwa } from '@/components/providers/PwaProvider';
import { Download, LogOut, Menu, Settings, ShieldCheck, Sun, Moon } from 'lucide-react';
import { currentAdminPage, roleLabels } from './navigation';
import { useEffect, useState } from 'react';

interface Props { onMenuClick: () => void; sidebarOpen: boolean }

function applyDocumentTheme(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const color = dark ? '#0b1120' : '#ffffff';
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length > 0) {
    metas.forEach((meta) => {
      meta.removeAttribute('media');
      meta.setAttribute('content', color);
    });
  } else {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = color;
    document.head.appendChild(meta);
  }
}

export default function AdminHeader({ onMenuClick, sidebarOpen }: Props) {
  const { username, role, canAdmin, logout } = useAuth();
  const { isStandalone, installApp } = usePwa();
  const pathname = usePathname();
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      const saved = localStorage.getItem('theme');
      const shouldDark = saved === 'dark' || (!saved && media.matches);
      setIsDark(shouldDark);
      applyDocumentTheme(shouldDark);
    };
    sync();
    const handleMediaChange = () => {
      if (!localStorage.getItem('theme')) sync();
    };
    media.addEventListener?.('change', handleMediaChange);
    return () => media.removeEventListener?.('change', handleMediaChange);
  }, []);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    localStorage.setItem('theme', nextDark ? 'dark' : 'light');
    applyDocumentTheme(nextDark);
  };

  return (
    <header className="admin-header">
      <button
        onClick={onMenuClick}
        className="admin-icon-button admin-mobile-only"
        aria-label="Mở trình đơn"
        aria-controls="admin-sidebar"
        aria-expanded={sidebarOpen}
      >
        <Menu />
      </button>
      <div className="admin-header-location">
        <span>Quản trị</span>
        <span aria-hidden="true">/</span>
        <strong>{currentAdminPage(pathname)}</strong>
      </div>
      <div className="admin-header-actions">
        {!isStandalone && (
          <button
            onClick={() => void installApp()}
            className="admin-icon-button"
            aria-label="Cài đặt ứng dụng PWA"
            title="Tải về / Cài đặt ứng dụng WiFi Marketing"
          >
            <Download />
          </button>
        )}
        <button
          onClick={toggleTheme}
          className="admin-icon-button"
          aria-label={isDark ? "Chuyển sang chế độ Sáng" : "Chuyển sang chế độ Tối"}
          title={isDark ? "Chuyển sang chế độ Sáng" : "Chuyển sang chế độ Tối"}
        >
          {isDark ? <Sun className="text-amber-400" /> : <Moon />}
        </button>
        {canAdmin ? (
          <Link
            href="/admin/settings"
            className="admin-icon-button"
            aria-label="Cài đặt hệ thống"
            title="Cài đặt hệ thống"
          >
            <Settings />
          </Link>
        ) : (
          <Link
            href="/admin/security"
            className="admin-icon-button"
            aria-label="Bảo mật tài khoản"
            title="Xác thực hai bước"
          >
            <ShieldCheck />
          </Link>
        )}
        <div className="admin-header-identity">
          <strong>{username}</strong>
          <span>{role ? roleLabels[role] : ''}</span>
        </div>
        <button
          onClick={() => void logout()}
          className="admin-icon-button"
          aria-label="Đăng xuất"
          title="Đăng xuất"
        >
          <LogOut />
        </button>
      </div>
    </header>
  );
}
