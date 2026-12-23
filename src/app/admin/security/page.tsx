'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/ui/operations';

export default function SecurityPage() {
  const {
    token,
    role,
    mfaSetupRequired,
    passwordChangeRequired,
    passwordExpired,
    idleTimeoutSeconds,
    persistentSession,
    sessionTtlSeconds,
    refreshSession,
  } = useAuth();
  const [status, setStatus] = useState<{ available: boolean; enabled: boolean; remainingRecoveryCodes?: number; totalRecoveryCodes?: number } | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; uri: string; qrDataUrl?: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwNotice, setPwNotice] = useState('');

  useEffect(() => {
    if (token && role && !passwordChangeRequired) {
      let active = true;
      setError('');
      api
        .get<{ data: { available: boolean; enabled: boolean; remainingRecoveryCodes?: number; totalRecoveryCodes?: number } }>('/api/auth/mfa', token)
        .then(result => { if (active) setStatus(result.data); })
        .catch(() => { if (active) setError('Không đọc được trạng thái 2FA. Vui lòng tải lại trang.'); });
      return () => { active = false; };
    }
  }, [token, role, passwordChangeRequired]);

  async function runAction(action: 'begin' | 'enable' | 'disable' | 'regenerate') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.post<{
        data: { secret?: string; uri?: string; qrDataUrl?: string; recoveryCodes?: string[]; token?: string; remainingRecoveryCodes?: number; totalRecoveryCodes?: number };
      }>('/api/auth/mfa', { action, password, code }, token || undefined);
      if (action === 'begin') {
        setSetup({ secret: result.data.secret!, uri: result.data.uri!, qrDataUrl: result.data.qrDataUrl });
      } else {
        if (result.data.token) localStorage.setItem('token', result.data.token);
        setPassword('');
        setCode('');
        setSetup(null);
        if (result.data.recoveryCodes) {
          setCodes(result.data.recoveryCodes);
          setStatus(prev =>
            prev
              ? {
                  ...prev,
                  enabled: true,
                  remainingRecoveryCodes: result.data.remainingRecoveryCodes ?? result.data.recoveryCodes!.length,
                  totalRecoveryCodes: result.data.totalRecoveryCodes ?? 8,
                }
              : prev,
          );
          await refreshSession(result.data.token);
        } else {
          window.location.reload();
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật MFA.');
    } finally {
      setBusy(false);
    }
  }

  async function submitMfa(event: FormEvent) {
    event.preventDefault();
    await runAction(status?.enabled ? 'disable' : setup ? 'enable' : 'begin');
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (pwBusy) return;
    setPwError('');
    setPwNotice('');
    if (newPassword !== confirmPassword) {
      setPwError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setPwBusy(true);
    try {
      const result = await api.post<{ data: { token?: string } }>(
        '/api/auth/password',
        { currentPassword, newPassword },
        token || undefined,
      );
      if (result.data?.token) localStorage.setItem('token', result.data.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwNotice('Đã đổi mật khẩu thành công. Các phiên đăng nhập cũ đã được thu hồi.');
      await refreshSession(result.data?.token);
    } catch (cause) {
      setPwError(cause instanceof Error ? cause.message : 'Không thể đổi mật khẩu.');
    } finally {
      setPwBusy(false);
    }
  }

  async function copySecret() {
    if (!setup?.secret) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  if (!role) return <p className="admin-error">Tài khoản không có quyền thiết lập bảo mật.</p>;

  const minPwLen = status?.enabled ? 12 : 14;
  const sessionPolicyDescription =
    idleTimeoutSeconds > 0
      ? `Phiên tự động khóa sau ${Math.round(idleTimeoutSeconds / 60)} phút không hoạt động (TCVN 14423:2026).`
      : persistentSession
        ? `Duy trì phiên đăng nhập tự gia hạn đến ${Math.max(1, Math.round((sessionTtlSeconds || 30 * 86400) / 86400))} ngày khi có sử dụng.`
        : `Phiên đăng nhập có hiệu lực tối đa ${Math.max(1, Math.round((sessionTtlSeconds || 8 * 3600) / 3600))} giờ.`;

  return (
    <section className="admin-page max-w-xl space-y-6">
      <PageHeader
        eyebrow="Bảo mật tài khoản"
        title="Xác thực hai bước & Mật khẩu"
        description={sessionPolicyDescription}
      />

      {passwordChangeRequired && (
        <p role="alert" className="admin-error">
          {passwordExpired
            ? 'Mật khẩu quản trị đã quá thời hạn sử dụng (60 ngày). Vui lòng đổi mật khẩu mới để tiếp tục.'
            : 'Bạn cần đổi mật khẩu trong lần đăng nhập đầu tiên trước khi truy cập các chức năng khác.'}
        </p>
      )}
      {mfaSetupRequired && !passwordChangeRequired && (
        <p role="alert" className="admin-error">
          Tài khoản bắt buộc kích hoạt xác thực hai bước (MFA TOTP) trước khi sử dụng hệ thống.
        </p>
      )}

      <div className="admin-panel p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">1. Đổi mật khẩu tài khoản</h2>
        <p className="text-xs text-slate-600">
          Yêu cầu tối thiểu {minPwLen} ký tự, gồm chữ thường, chữ hoa, chữ số và ký tự đặc biệt; không trùng 5 mật khẩu gần nhất.
        </p>
        {pwError && <p role="alert" className="admin-error">{pwError}</p>}
        {pwNotice && <p role="status" className="text-sm text-emerald-700">{pwNotice}</p>}
        <form onSubmit={submitPassword} className="space-y-3">
          <div className="grid gap-1.5">
            <label htmlFor="pw-current" className="text-sm font-medium text-slate-700">Mật khẩu hiện tại</label>
            <input id="pw-current" type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} autoComplete="current-password" required disabled={pwBusy} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900" />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="pw-new" className="text-sm font-medium text-slate-700">Mật khẩu mới</label>
            <input id="pw-new" type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" minLength={minPwLen} maxLength={128} required disabled={pwBusy} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900" />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="pw-confirm" className="text-sm font-medium text-slate-700">Nhập lại mật khẩu mới</label>
            <input id="pw-confirm" type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" minLength={minPwLen} maxLength={128} required disabled={pwBusy} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900" />
          </div>
          <button type="submit" className="admin-button admin-button-primary" disabled={pwBusy}>
            {pwBusy ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}
          </button>
        </form>
      </div>

      <div className="admin-panel p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">2. Xác thực hai bước (2FA)</h2>
        {error && <p role="alert" className="admin-error">{error}</p>}
        {passwordChangeRequired ? (
          <p className="text-sm text-slate-600">Đổi mật khẩu ở trên để tiếp tục thiết lập 2FA.</p>
        ) : codes.length > 0 ? (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Lưu mã khôi phục</h3>
            <p className="text-sm text-slate-600">Các mã này chỉ xuất hiện một lần. Lưu ở nơi an toàn; mỗi mã chỉ sử dụng được một lần.</p>
            <ul className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs">
              {codes.map(value => (
                <li key={value}><code>{value}</code></li>
              ))}
            </ul>
            <button type="button" className="admin-button" onClick={() => window.location.reload()}>Đã lưu, hoàn tất</button>
          </div>
        ) : status ? (
          <>
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <span className="text-sm font-medium text-slate-700">Trạng thái bảo mật</span>
              <span className="ui-pill" data-tone={status.enabled ? 'ok' : 'warn'}>{status.enabled ? 'Đã bật 2FA' : 'Chưa bật 2FA'}</span>
            </div>
            {status.enabled && typeof status.remainingRecoveryCodes === 'number' && (
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <span className="text-sm font-medium text-slate-700">Mã khôi phục dự phòng</span>
                <span className="ui-pill" data-tone={status.remainingRecoveryCodes === 0 ? 'crit' : status.remainingRecoveryCodes <= 2 ? 'warn' : 'ok'}>
                  Còn {status.remainingRecoveryCodes}/{status.totalRecoveryCodes ?? 8} mã khôi phục
                </span>
              </div>
            )}
            {!status.available && !status.enabled ? (
              <p className="text-sm text-slate-600">Chức năng thiết lập MFA chưa được bật trên máy chủ.</p>
            ) : (
              <form onSubmit={submitMfa} className="space-y-4">
                {setup && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <p className="text-sm font-medium text-slate-800">Bước 1: Quét mã QR bằng Google Authenticator</p>
                    <p className="text-xs text-slate-600">
                      Mở ứng dụng Google Authenticator (hoặc ứng dụng TOTP tương thích), chọn dấu <strong>+</strong> → <strong>Quét mã QR</strong>, sau đó nhập mã 6 số bên dưới.
                    </p>
                    {setup.qrDataUrl && (
                      <div className="flex justify-center py-2">
                        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                          <img src={setup.qrDataUrl} alt="Mã QR xác thực hai bước Google Authenticator" width={220} height={220} className="block h-[220px] w-[220px]" />
                        </div>
                      </div>
                    )}
                    <div className="space-y-1.5 pt-1 border-t border-slate-200">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-600">Hoặc nhập khóa thiết lập thủ công:</span>
                        <button type="button" onClick={copySecret} className="text-xs font-medium text-blue-600 hover:underline">{copied ? 'Đã sao chép' : 'Sao chép khóa'}</button>
                      </div>
                      <code className="block break-all rounded border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 select-all">{setup.secret}</code>
                      <p><a href={setup.uri} className="text-xs font-medium text-blue-600 hover:underline">Mở trực tiếp trên ứng dụng xác thực</a></p>
                    </div>
                  </div>
                )}
                <div className="grid gap-1.5">
                  <label htmlFor="security-password" className="text-sm font-medium text-slate-700">Mật khẩu hiện tại</label>
                  <input id="security-password" type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required disabled={busy} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                {(setup || status.enabled) && (
                  <div className="grid gap-1.5">
                    <label htmlFor="security-code" className="text-sm font-medium text-slate-700">
                      {setup ? 'Bước 2: Nhập mã 6 số từ Google Authenticator' : 'Mã xác thực hoặc mã khôi phục'}
                    </label>
                    <input id="security-code" value={code} onChange={event => setCode(event.target.value)} autoComplete="one-time-code" inputMode={setup ? "numeric" : "text"} placeholder={setup ? '000000' : ''} maxLength={32} required disabled={busy} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" className="admin-button admin-button-primary" disabled={busy}>
                    {busy ? 'Đang xử lý…' : status.enabled ? 'Tắt xác thực hai bước' : setup ? 'Xác nhận bật 2FA' : 'Tạo mã QR thiết lập 2FA'}
                  </button>
                  {status.enabled && (
                    <button
                      type="button"
                      className="admin-button"
                      disabled={busy || !password || !/^\d{6}$/.test(code.trim())}
                      title="Nhập mật khẩu và mã TOTP 6 số hiện tại để cấp lại 8 mã khôi phục mới"
                      onClick={() => void runAction('regenerate')}
                    >
                      Tạo lại 8 mã khôi phục
                    </button>
                  )}
                  {setup && (
                    <button type="button" className="admin-button" disabled={busy} onClick={() => { setSetup(null); setCode(''); setError(''); }}>
                      Hủy
                    </button>
                  )}
                </div>
              </form>
            )}
          </>
        ) : !error && (
          <p className="text-sm text-slate-500">Đang tải…</p>
        )}
      </div>
    </section>
  );
}
