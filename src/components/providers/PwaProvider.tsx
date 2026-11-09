'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface PwaContextValue {
  isStandalone: boolean;
  canInstallPrompt: boolean;
  installApp: () => Promise<void>;
  openInstallGuide: () => void;
  closeInstallGuide: () => void;
}

const PwaContext = createContext<PwaContextValue>({
  isStandalone: false,
  canInstallPrompt: false,
  installApp: async () => undefined,
  openInstallGuide: () => undefined,
  closeInstallGuide: () => undefined,
});

export function usePwa() {
  return useContext(PwaContext);
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Register Service Worker for PWA installability
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => undefined);
    }

    // 2. Detect Standalone PWA display mode
    const standaloneMedia = window.matchMedia('(display-mode: standalone)');
    const checkStandalone = () => {
      const nav = window.navigator as Navigator & { standalone?: boolean };
      const standalone =
        standaloneMedia.matches ||
        Boolean(nav.standalone) ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches;
      setIsStandalone(standalone);
      document.documentElement.classList.toggle('is-pwa-standalone', standalone);
    };

    checkStandalone();
    standaloneMedia.addEventListener?.('change', checkStandalone);

    // 3. Capture native beforeinstallprompt event
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setShowGuide(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    // 4. Prevent Zoom In / Zoom Out on Mobile & PWA
    let lastTouchEnd = 0;

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      // Block pinch-to-zoom when more than 1 finger or scale !== 1
      const touchEventWithScale = event as TouchEvent & { scale?: number };
      if (
        event.touches.length > 1 ||
        (typeof touchEventWithScale.scale === 'number' &&
          touchEventWithScale.scale !== 1)
      ) {
        event.preventDefault();
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      const now = Date.now();
      if (now - lastTouchEnd <= 280) {
        event.preventDefault();
      }
      lastTouchEnd = now;
    };

    const handleGesture = (event: Event) => {
      event.preventDefault();
    };

    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        (event.key === '+' ||
          event.key === '-' ||
          event.key === '=' ||
          event.key === '0')
      ) {
        event.preventDefault();
      }
    };

    document.addEventListener('touchstart', handleTouchStart, {
      passive: false,
    });
    document.addEventListener('touchmove', handleTouchMove, {
      passive: false,
    });
    document.addEventListener('touchend', handleTouchEnd, {
      passive: false,
    });
    document.addEventListener('gesturestart', handleGesture, {
      passive: false,
    });
    document.addEventListener('gesturechange', handleGesture, {
      passive: false,
    });
    document.addEventListener('gestureend', handleGesture, {
      passive: false,
    });
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      standaloneMedia.removeEventListener?.('change', checkStandalone);
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('gesturestart', handleGesture);
      document.removeEventListener('gesturechange', handleGesture);
      document.removeEventListener('gestureend', handleGesture);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const installApp = useCallback(async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredPrompt(null);
        }
        return;
      } catch {
        // Fall through to guide modal
      }
    }
    setShowGuide(true);
  }, [deferredPrompt]);

  const openInstallGuide = useCallback(() => setShowGuide(true), []);
  const closeInstallGuide = useCallback(() => setShowGuide(false), []);

  const value = useMemo<PwaContextValue>(
    () => ({
      isStandalone,
      canInstallPrompt: Boolean(deferredPrompt),
      installApp,
      openInstallGuide,
      closeInstallGuide,
    }),
    [
      isStandalone,
      deferredPrompt,
      installApp,
      openInstallGuide,
      closeInstallGuide,
    ]
  );

  return (
    <PwaContext.Provider value={value}>
      {children}
      {showGuide && (
        <div
          className="pwa-install-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          onClick={closeInstallGuide}
        >
          <div
            className="pwa-install-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pwa-install-modal-header">
              <div className="pwa-install-modal-brand">
                <img
                  src="/icons/icon-192x192.png"
                  alt="WiFi Marketing Icon"
                  width={48}
                  height={48}
                  className="pwa-install-modal-icon"
                />
                <div>
                  <h2 id="pwa-install-title">Cài đặt ứng dụng WiFi Marketing</h2>
                  <p>Sử dụng nhanh trên điện thoại &amp; máy tính như ứng dụng gốc</p>
                </div>
              </div>
              <button
                type="button"
                className="pwa-install-modal-close"
                onClick={closeInstallGuide}
                aria-label="Đóng hướng dẫn cài đặt"
              >
                ✕
              </button>
            </div>

            <div className="pwa-install-modal-steps">
              <div className="pwa-install-step">
                <strong>Trên iPhone / iPad (Safari):</strong>
                <p>
                  Nhấn biểu tượng <span>Chia sẻ (Share)</span> ở thanh công cụ dưới cùng, sau đó chọn{' '}
                  <span>&ldquo;Thêm vào Màn hình chính&rdquo; (Add to Home Screen)</span>.
                </p>
              </div>
              <div className="pwa-install-step">
                <strong>Trên điện thoại Android (Chrome):</strong>
                <p>
                  Nhấn biểu tượng <span>Menu (⋮)</span> ở góc trên bên phải trình duyệt và chọn{' '}
                  <span>&ldquo;Cài đặt ứng dụng&rdquo;</span> hoặc{' '}
                  <span>&ldquo;Thêm vào Màn hình chính&rdquo;</span>.
                </p>
              </div>
              <div className="pwa-install-step">
                <strong>Trên Máy tính / PC (Chrome, Edge):</strong>
                <p>
                  Nhấn vào biểu tượng <span>Cài đặt WiFi Marketing (⊕ / ⬇)</span> nằm ở góc phải thanh địa chỉ URL của trình duyệt.
                </p>
              </div>
            </div>

            <div className="pwa-install-modal-footer">
              <button
                type="button"
                className="pwa-install-modal-done"
                onClick={closeInstallGuide}
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </PwaContext.Provider>
  );
}

