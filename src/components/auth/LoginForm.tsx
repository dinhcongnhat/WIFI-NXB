'use client';

import { useState, type FormEvent } from 'react';
import { useAuth } from './AuthProvider';
import { usePwa } from '@/components/providers/PwaProvider';

const LOGIN_FEATURES = [
  {
    icon: '/login/icon-wifi.png',
    line1: 'Quản lý WiFi',
    line2: 'tập trung',
  },
  {
    icon: '/login/icon-users.png',
    line1: 'Chiến dịch',
    line2: 'Marketing',
  },
  {
    icon: '/login/icon-stats.png',
    line1: 'Thống kê &',
    line2: 'Báo cáo',
  },
  {
    icon: '/login/icon-settings.png',
    line1: 'Cấu hình',
    line2: 'hệ thống',
  },
] as const;

const FLOATING_CARDS = [
  {
    id: 'bar-chart',
    src: '/login/card-chart-bar.png',
    positionClass: 'is-top-left',
  },
  {
    id: 'video-play',
    src: '/login/card-video-play.png',
    positionClass: 'is-bottom-left',
  },
  {
    id: 'users-group',
    src: '/login/card-users.png',
    positionClass: 'is-top-right',
  },
  {
    id: 'line-chart',
    src: '/login/card-chart-line.png',
    positionClass: 'is-bottom-right',
  },
] as const;

export default function LoginForm() {
  const { login } = useAuth();
  const { canInstallPrompt, isStandalone, installApp } = usePwa();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [mfaRequired,setMfaRequired]=useState(false);
  const [code,setCode]=useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const result=await login(username.trim(), password,code||undefined);if(result==='mfa-required')setMfaRequired(true);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Không thể đăng nhập. Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="admin-login">
      <div className="admin-login-bg" aria-hidden="true">
        <div className="admin-login-bg-glow is-left" />
        <div className="admin-login-bg-glow is-right" />
      </div>

      {canInstallPrompt && !isStandalone && (
        <button
          type="button"
          className="admin-login-pwa-btn"
          onClick={() => void installApp()}
          title="Cài đặt ứng dụng WiFi Marketing về thiết bị"
        >
          <img
            src="/icons/icon-72x72.png"
            alt=""
            width={20}
            height={20}
            aria-hidden="true"
          />
          <span>Tải ứng dụng</span>
        </button>
      )}

      <div className="admin-login-container">
        <div className="admin-login-grid">
          {/* Cột trái: Thương hiệu, 3D WiFi Hologram & Các tính năng chính */}
          <div className="admin-login-showcase">
            <div className="admin-login-brand">
              <div className="admin-login-logo-wrap">
                <img
                  src="/login/logo-st.png"
                  alt="ST Logo"
                  width={68}
                  height={64}
                  className="admin-login-logo"
                />
              </div>
              <div className="admin-login-brand-text">
                <strong>
                  <span className="is-white">WiFi</span>{' '}
                  <span className="is-accent">Marketing</span>
                </strong>
                <span>Hệ thống quản trị mạng và truy cập</span>
              </div>
            </div>

            <div className="admin-login-stage" aria-hidden="true">
              <div className="admin-login-stage-glow" />
              <div className="admin-login-wifi-waves">
                <span className="admin-login-wave is-wave-1" />
                <span className="admin-login-wave is-wave-2" />
                <span className="admin-login-wave is-wave-3" />
              </div>

              <div className="admin-login-hero-wrap">
                <img
                  src="/login/wifi-3d-hero.png"
                  alt=""
                  width={480}
                  height={480}
                  className="admin-login-hero-img"
                />
              </div>

              {FLOATING_CARDS.map((card) => (
                <div
                  key={card.id}
                  className={`admin-login-float-card ${card.positionClass}`}
                >
                  <img
                    src={card.src}
                    alt=""
                    width={132}
                    height={132}
                    loading="eager"
                  />
                </div>
              ))}
            </div>

            <div
              className="admin-login-features"
              aria-label="Tính năng hệ thống"
            >
              {LOGIN_FEATURES.map((item) => (
                <div key={item.line1} className="admin-login-feature-item">
                  <div className="admin-login-feature-icon">
                    <img
                      src={item.icon}
                      alt=""
                      width={34}
                      height={34}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="admin-login-feature-label">
                    <span>{item.line1}</span>
                    <span>{item.line2}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Cột phải: Form đăng nhập Dark Glassmorphism */}
          <div className="admin-login-panel">
            <section
              className="admin-login-card"
              aria-labelledby="login-heading"
            >
              <span
                className="admin-login-card-flare is-top-left"
                aria-hidden="true"
              />
              <span
                className="admin-login-card-flare is-top-right"
                aria-hidden="true"
              />
              <span
                className="admin-login-card-flare is-bottom-right"
                aria-hidden="true"
              />

              <div className="admin-login-symbol" aria-hidden="true">
                <img
                  src="/login/icon-lock-badge.png"
                  alt=""
                  width={76}
                  height={76}
                />
              </div>

              <h1 id="login-heading">Đăng nhập quản trị</h1>
              <p className="admin-login-subtitle">
                Sử dụng tài khoản được cấp để truy cập hệ thống
              </p>

              <form onSubmit={handleSubmit} aria-busy={loading}>
                <div className="admin-login-field">
                  <label htmlFor="admin-username">
                    <img
                      src="/login/icon-user-input.png"
                      alt=""
                      width={16}
                      height={16}
                      aria-hidden="true"
                      className="admin-login-label-icon"
                    />
                    Tên đăng nhập
                  </label>
                  <div className="admin-login-input-wrap">
                    <img
                      src="/login/icon-user-input.png"
                      alt=""
                      width={18}
                      height={18}
                      aria-hidden="true"
                      className="admin-login-input-icon"
                    />
                    <input
                      id="admin-username"
                      name="username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="admin"
                      autoComplete="username"
                      required
                      autoCapitalize="none"
                      spellCheck={false}
                      disabled={loading}
                    />
                  </div>
                </div>

                <div className="admin-login-field">
                  <label htmlFor="admin-password">
                    <img
                      src="/login/icon-lock-input.png"
                      alt=""
                      width={16}
                      height={16}
                      aria-hidden="true"
                      className="admin-login-label-icon"
                    />
                    Mật khẩu
                  </label>
                  <div className="admin-login-input-wrap is-password">
                    <img
                      src="/login/icon-lock-input.png"
                      alt=""
                      width={18}
                      height={18}
                      aria-hidden="true"
                      className="admin-login-input-icon"
                    />
                    <input
                      id="admin-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="•••••••"
                      autoComplete="current-password"
                      required
                      disabled={loading}
                      aria-describedby={error ? 'login-error' : undefined}
                    />
                    <button
                      type="button"
                      className="admin-login-password-toggle"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'
                      }
                      title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      disabled={loading}
                    >
                      <img
                        src={
                          showPassword
                            ? '/login/icon-eye.png'
                            : '/login/icon-eye-off.png'
                        }
                        alt=""
                        width={20}
                        height={20}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>

                {mfaRequired && <div className="admin-login-field"><label htmlFor="admin-mfa-code">Mã xác thực hai bước hoặc mã khôi phục</label><input id="admin-mfa-code" name="code" value={code} onChange={event=>setCode(event.target.value)} autoComplete="one-time-code" maxLength={32} required disabled={loading}/></div>}

                {error && (
                  <p id="login-error" role="alert" className="admin-error">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="admin-button admin-button-primary admin-login-submit"
                  disabled={loading}
                >
                  <img
                    src="/login/icon-login-btn.png"
                    alt=""
                    width={20}
                    height={20}
                    aria-hidden="true"
                    className="admin-login-submit-icon"
                  />
                  <span>{loading ? 'Đang đăng nhập…' : 'Đăng nhập'}</span>
                </button>
              </form>
            </section>
          </div>
        </div>

        <footer className="admin-login-footer-wrap">
          <span className="admin-login-footer-line is-left" aria-hidden="true" />
          <p className="admin-login-footer">
            WiFi Marketing <span aria-hidden="true">·</span> Cổng quản trị nội bộ
          </p>
          <span className="admin-login-footer-line is-right" aria-hidden="true" />
        </footer>
      </div>
    </main>
  );
}
