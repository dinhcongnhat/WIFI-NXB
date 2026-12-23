'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Save, X, RefreshCw, Pencil, Trash2, Unlock } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/components/auth/AuthProvider';
import { FEATURES, ROLE_LABELS, ROLE_PRESETS, normalizePermissions, type AdminRole, type FeatureKey, type FeaturePermissions } from '@/lib/permissions';
import { PageHeader, Panel, StatusPill } from '@/components/ui/operations';

interface Account {
  id: string;
  username: string;
  role: string;
  permissions: FeaturePermissions;
  disabled: boolean;
  mfaEnabled: boolean;
  department?: string;
  ownerManager?: string;
  lastLoginAt?: string | null;
  mustChangePassword?: boolean;
  passwordExpired?: boolean;
}
interface Form {
  id: string;
  username: string;
  password: string;
  role: AdminRole;
  permissions: FeaturePermissions;
  disabled: boolean;
  department: string;
  ownerManager: string;
  mustChangePassword: boolean;
}
const ROLES = Object.keys(ROLE_LABELS) as AdminRole[];
const ROLE_HINTS: Record<AdminRole, string> = {
  SUPERADMIN: 'Toàn quyền: mọi tính năng, tài khoản, cài đặt hệ thống và API nâng cao.',
  OPERATOR: 'Gợi ý: Tổng quan, Giám sát hệ thống, UniFi, MikroTik. Có thể tích thêm hoặc bỏ bớt.',
  EDITOR: 'Gợi ý: Tổng quan, Điểm danh họp, Mẫu hiển thị, Chiến dịch, Thư viện, Báo cáo. Có thể tích thêm hoặc bỏ bớt.',
};
const presetFor = (role: AdminRole): FeaturePermissions => (role === 'SUPERADMIN' ? {} : { ...ROLE_PRESETS[role] });
const empty = (): Form => ({
  id: '',
  username: '',
  password: '',
  role: 'OPERATOR',
  permissions: presetFor('OPERATOR'),
  disabled: false,
  department: '',
  ownerManager: '',
  mustChangePassword: true,
});
const roleLabel = (role: string) => ROLE_LABELS[role as AdminRole] ?? role;

function permissionSummary(account: Account): string {
  if (account.role === 'SUPERADMIN') return 'Toàn quyền';
  const granted = FEATURES.filter(feature => account.permissions?.[feature.key]);
  if (!granted.length) return 'Chưa cấp tính năng';
  return granted.map(feature => `${feature.label}${account.permissions[feature.key] === 'edit' ? '' : ' (xem)'}`).join(', ');
}

export default function AccountsPage() {
  const { canAdmin, username: me } = useAuth();
  const [rows, setRows] = useState<Account[]>([]);
  const [form, setForm] = useState<Form>(empty);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    try {
      const r = await api.get<{ data: Account[] }>('/api/admin/accounts');
      setRows(r.data);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    if (canAdmin) void load();
  }, [canAdmin]);

  const open = (next: Form) => {
    setForm(next);
    setEditing(true);
    setError('');
    setNotice('');
  };
  const setRole = (role: AdminRole) => setForm(current => ({ ...current, role, permissions: presetFor(role) }));
  const setAccess = (feature: FeatureKey, view: boolean, edit: boolean) =>
    setForm(current => {
      const permissions = { ...current.permissions };
      if (edit) permissions[feature] = 'edit';
      else if (view) permissions[feature] = 'view';
      else delete permissions[feature];
      return { ...current, permissions };
    });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/api/admin/accounts', { ...form, id: form.id || undefined, password: form.password || undefined });
      setEditing(false);
      setNotice(`Đã lưu tài khoản ${form.username}. Quyền mới có hiệu lực ngay ở thao tác tiếp theo của người dùng.`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const unlock = async (account: Account) => {
    if (!confirm(`Mở khóa đăng nhập khẩn cấp cho tài khoản "${account.username}"?`)) return;
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/admin/accounts/${encodeURIComponent(account.id)}/unlock`, { enableAccount: account.disabled });
      setNotice(`Đã mở khóa khẩn cấp cho tài khoản ${account.username} và ghi nhật ký kiểm toán.`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (account: Account) => {
    if (!confirm(`Xóa vĩnh viễn tài khoản "${account.username}"? Người dùng này sẽ bị đăng xuất ngay.`)) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/api/admin/accounts/${encodeURIComponent(account.id)}`);
      setNotice(`Đã xóa tài khoản ${account.username}.`);
      if (form.id === account.id) setEditing(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!canAdmin) return <p className="admin-error">Chỉ Superadmin được quản lý tài khoản.</p>;
  const superadmin = form.role === 'SUPERADMIN';
  return (
    <div>
      <PageHeader
        eyebrow="Hệ thống"
        title="Tài khoản quản trị"
        description="Quản lý vòng đời tài khoản (TCVN 14423:2026): mật khẩu mạnh ≥14 ký tự (≥12 khi có MFA), tự khóa sau 45 ngày không hoạt động, mở khóa khẩn cấp có kiểm toán."
        actions={
          <>
            <button className="ui-btn" onClick={() => void load()}><RefreshCw size={16} />Làm mới</button>
            <button className="ui-btn ui-btn-primary" onClick={() => open(empty())}><Plus size={16} />Thêm tài khoản</button>
          </>
        }
      />
      {error && <p role="alert" className="admin-error mb-4">{error}</p>}
      {notice && <p role="status" className="mb-4 text-blue-700">{notice}</p>}

      {editing && (
        <Panel
          className="mb-4"
          title={form.id ? `Sửa tài khoản ${form.username}` : 'Thêm tài khoản'}
          actions={<button className="ui-btn ui-btn-sm" onClick={() => setEditing(false)} aria-label="Đóng biểu mẫu"><X size={16} /></button>}
        >
          <form onSubmit={save} className="grid gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2">
                Tên đăng nhập
                <input required minLength={3} maxLength={64} pattern="[a-zA-Z0-9_.\-]+" autoComplete="off" className="rounded border border-slate-300 p-2" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} />
              </label>
              <label className="grid gap-2">
                {form.id ? 'Mật khẩu mới (để trống để giữ nguyên)' : 'Mật khẩu (≥14 ký tự: thường, hoa, số, đặc biệt)'}
                <input type="password" required={!form.id} minLength={12} maxLength={128} autoComplete="new-password" className="rounded border border-slate-300 p-2" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} />
              </label>
              <label className="grid gap-2">
                Phòng ban / Đơn vị
                <input maxLength={120} placeholder="VD: Phòng CNTT" className="rounded border border-slate-300 p-2" value={form.department} onChange={e => setForm({ ...form, department: e.target.value })} />
              </label>
              <label className="grid gap-2">
                Người quản lý trực tiếp
                <input maxLength={120} placeholder="VD: Trưởng phòng CNTT" className="rounded border border-slate-300 p-2" value={form.ownerManager} onChange={e => setForm({ ...form, ownerManager: e.target.value })} />
              </label>
            </div>

            <fieldset className="grid gap-2">
              <legend className="mb-2 font-medium">Vai trò</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {ROLES.map(role => (
                  <label key={role} className="flex items-start gap-2 rounded border border-slate-300 p-3">
                    <input type="radio" name="role" className="mt-1" checked={form.role === role} onChange={() => setRole(role)} />
                    <span><strong>{ROLE_LABELS[role]}</strong><br /><small className="text-slate-500">{ROLE_HINTS[role]}</small></span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="grid gap-2" disabled={superadmin}>
              <legend className="mb-2 font-medium">Tính năng được dùng</legend>
              {superadmin ? (
                <p className="text-slate-500">Superadmin có toàn quyền trên mọi tính năng.</p>
              ) : (
                <div className="admin-table-scroll">
                  <table className="ui-table-cards">
                    <thead><tr><th>Tính năng</th><th>Truy cập (xem)</th><th>Chỉnh sửa (thêm/sửa/xóa)</th></tr></thead>
                    <tbody>
                      {FEATURES.map(feature => {
                        const granted = form.permissions[feature.key];
                        return (
                          <tr key={feature.key}>
                            <td data-label="Tính năng"><strong>{feature.label}</strong><br /><small className="text-slate-500">{feature.description}</small></td>
                            <td data-label="Truy cập"><label className="flex items-center gap-2"><input type="checkbox" checked={!!granted} onChange={e => setAccess(feature.key, e.target.checked, false)} aria-label={`Truy cập ${feature.label}`} />Xem</label></td>
                            <td data-label="Chỉnh sửa"><label className="flex items-center gap-2"><input type="checkbox" checked={granted === 'edit'} onChange={e => setAccess(feature.key, true, e.target.checked)} aria-label={`Chỉnh sửa ${feature.label}`} />Chỉnh sửa</label></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {!superadmin && <small className="text-slate-500">Chỉ các tab được tích mới hiện khi người dùng đăng nhập. Quản lý tài khoản, cài đặt hệ thống, kết nối mạng, API nâng cao và lệnh khởi động lại/nâng cấp thiết bị luôn chỉ dành cho Superadmin.</small>}
            </fieldset>

            <div className="grid gap-2">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.mustChangePassword} onChange={e => setForm({ ...form, mustChangePassword: e.target.checked })} />
                Yêu cầu đổi mật khẩu ở lần đăng nhập tiếp theo
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.disabled} disabled={!!form.id && form.username === me} onChange={e => setForm({ ...form, disabled: e.target.checked })} />
                Vô hiệu hóa tài khoản (giữ lại nhưng không cho đăng nhập)
              </label>
            </div>
            <div className="flex gap-2">
              <button className="ui-btn ui-btn-primary" disabled={busy || (!superadmin && !Object.keys(normalizePermissions(form.permissions)).length)}>
                <Save size={16} />{busy ? 'Đang lưu…' : 'Lưu tài khoản'}
              </button>
              <button type="button" className="ui-btn" onClick={() => setEditing(false)}>Hủy</button>
            </div>
          </form>
        </Panel>
      )}

      <Panel bodyClassName="admin-table-scroll">
        <table className="ui-table-cards">
          <thead>
            <tr>
              <th>Tên đăng nhập</th>
              <th>Vai trò / Đơn vị</th>
              <th>Tính năng được cấp</th>
              <th>Trạng thái & Đăng nhập cuối</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.id}>
                <td data-label="Tên đăng nhập">
                  <strong>{row.username}</strong>{row.username === me && <small className="text-slate-500"> (bạn)</small>}
                </td>
                <td data-label="Vai trò">
                  {roleLabel(row.role)}
                  {row.department && <><br /><small className="text-slate-500">{row.department}{row.ownerManager ? ` · ${row.ownerManager}` : ''}</small></>}
                </td>
                <td data-label="Tính năng được cấp">{permissionSummary(row)}</td>
                <td data-label="Trạng thái">
                  <StatusPill tone={row.disabled ? 'neutral' : 'ok'}>{row.disabled ? 'Đã vô hiệu hóa' : 'Đang hoạt động'}</StatusPill>
                  <small className="text-slate-500"> · {row.mfaEnabled ? 'Đã bật 2FA' : 'Chưa bật 2FA'}</small>
                  {row.mustChangePassword && <small className="text-amber-700"> · Đổi MK lần đầu</small>}
                  {row.passwordExpired && <small className="text-rose-700"> · Quá hạn MK</small>}
                  <br />
                  <small className="text-slate-500">
                    {row.lastLoginAt ? `Đăng nhập cuối: ${new Date(row.lastLoginAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` : 'Chưa ghi nhận đăng nhập'}
                  </small>
                </td>
                <td data-label="Thao tác">
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="ui-btn ui-btn-sm"
                      onClick={() =>
                        open({
                          id: row.id,
                          username: row.username,
                          password: '',
                          role: (ROLES.includes(row.role as AdminRole) ? row.role : 'OPERATOR') as AdminRole,
                          permissions: normalizePermissions(row.permissions),
                          disabled: row.disabled,
                          department: row.department || '',
                          ownerManager: row.ownerManager || '',
                          mustChangePassword: row.mustChangePassword === true,
                        })
                      }
                    >
                      <Pencil size={14} />Sửa
                    </button>
                    <button className="ui-btn ui-btn-sm" disabled={busy} title="Mở khóa đăng nhập khẩn cấp (xóa khóa brute-force / bật lại tài khoản)" onClick={() => void unlock(row)}>
                      <Unlock size={14} />Mở khóa
                    </button>
                    {row.username !== me && (
                      <button className="ui-btn ui-btn-sm ui-btn-danger" disabled={busy} onClick={() => void remove(row)}>
                        <Trash2 size={14} />Xóa
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="admin-empty-cell">Chưa có dữ liệu tài khoản.</td></tr>}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
