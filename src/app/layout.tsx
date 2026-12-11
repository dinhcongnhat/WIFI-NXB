import './portal-fonts.css';
import type { Metadata, Viewport } from 'next';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/vietnamese-400.css';
import '@fontsource/inter/vietnamese-500.css';
import '@fontsource/inter/vietnamese-600.css';
import '@fontsource/inter/vietnamese-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import './globals.css';
import { Toaster } from 'react-hot-toast';
import { SmoothScrollProvider } from '@/components/providers/SmoothScrollProvider';
import { PwaProvider } from '@/components/providers/PwaProvider';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  minimumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1120' },
  ],
};

export const metadata: Metadata = {
  title: 'WiFi Marketing — Hệ thống quản trị mạng và truy cập',
  description: 'Hệ thống quản trị mạng, chiến dịch quảng cáo và truy cập WiFi tập trung',
  applicationName: 'WiFi Management',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'WiFi Management',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: ['/favicon-32x32.png'],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;var s=localStorage.getItem('theme');var p=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;var dark=s==='dark'||(!s&&p);d.classList.toggle('dark',dark);d.setAttribute('data-theme',dark?'dark':'light');var standalone=(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||Boolean(window.navigator&&window.navigator.standalone)||(window.matchMedia&&window.matchMedia('(display-mode: window-controls-overlay)').matches);if(standalone)d.classList.add('is-pwa-standalone');if(s==='dark'||s==='light'){var c=dark?'#0b1120':'#ffffff';var metas=document.querySelectorAll('meta[name="theme-color"]');metas.forEach(function(m){m.removeAttribute('media');m.setAttribute('content',c);});}}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <PwaProvider>
          <SmoothScrollProvider>{children}</SmoothScrollProvider>
        </PwaProvider>
        <Toaster
          position="top-right"
          containerStyle={{
            top: 'calc(12px + env(safe-area-inset-top, 0px))',
            right: 'max(12px, env(safe-area-inset-right, 0px))',
            left: 'max(12px, env(safe-area-inset-left, 0px))',
          }}
          toastOptions={{
            duration: 3000,
            style: {
              background: 'var(--surface)',
              color: 'var(--ink-900)',
              border: '1px solid var(--line-strong)',
              borderRadius: '8px',
              fontSize: '14px',
              boxShadow: '0 8px 24px rgb(15 23 42 / 0.14)',
            },
          }}
        />
      </body>
    </html>
  );
}
