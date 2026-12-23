'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search, Shield } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { api } from '@/lib/api';
import { PageHeader, StatusPill } from '@/components/ui/operations';

interface AuditRow {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  connectionId: string | null;
  deviceId: string | null;
  before: unknown;
  after: unknown;
  status: string;
  error: string | null;
  createdAt: string;
}

interface AuditMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export default function AuditLogPage() {
  const { token, canAdmin } = useAuth();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [meta, setMeta] = useState<AuditMeta>({ page: 1, pageSize: 30, total: 0, totalPages: 1 });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token || !canAdmin) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '30' });
      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      const res = await api.get<{ data: AuditRow[]; meta: AuditMeta }>(`/api/admin/audit?${params}`, token);
      setRows(res.data || []);
      if (res.meta) setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được nhật ký kiểm toán.');
    } finally {
      setLoading(false);
    }
  }, [token, canAdmin, page, search, status]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);

  if (!canAdmin) return <p role="alert" className="admin-error">Chỉ Superadmin mới có quyền xem nhật ký kiểm toán.</p>;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Quản trị · Bảo mật"
        title="Nhật ký kiểm toán (Audit Log)"
        description="Ghi nhận các thao tác quản trị tài khoản, MFA, phân quyền, kết nối và cấu hình hệ thống."
        actions={
          <button type="button" onClick={() => void load()} disabled={loading} className="ui-btn">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Làm mới
          </button>
        }
      />

      {error && <p role="alert" className="admin-error">{error}</p>}

      <div className="ui-panel p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Tìm theo hành động (account, mfa...), tài khoản hoặc đối tượng..."
            className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900"
          />
        </div>
        <select
          aria-label="Lọc trạng thái kiểm toán"
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="verified">Thành công (verified)</option>
          <option value="accepted">Đã tiếp nhận (accepted)</option>
          <option value="failed">Thất bại (failed)</option>
        </select>
        <span className="text-xs text-slate-500 font-mono">Tổng: {meta.total.toLocaleString('vi-VN')} bản ghi</span>
      </div>

      <section className="admin-panel">
        <div className="admin-table-scroll">
          <table>
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Người thực hiện</th>
                <th>Hành động</th>
                <th>Trạng thái</th>
                <th>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="font-mono text-xs whitespace-nowrap">
                    {new Date(row.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                  </td>
                  <td className="font-medium text-slate-900">{row.actorName}</td>
                  <td className="font-mono text-xs text-blue-700">{row.action}</td>
                  <td>
                    <StatusPill tone={row.status === 'failed' ? 'crit' : row.status === 'verified' ? 'ok' : 'warn'}>
                      {row.status}
                    </StatusPill>
                  </td>
                  <td className="text-xs text-slate-600 max-w-md">
                    {row.error ? (
                      <span className="text-rose-700">{row.error}</span>
                    ) : row.after || row.before || row.deviceId ? (
                      <code className="block truncate font-mono text-xs">
                        {row.deviceId ? `target=${row.deviceId} ` : ''}
                        {JSON.stringify(row.after ?? row.before)}
                      </code>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="admin-empty-cell">
                    <Shield size={18} className="inline mr-2 text-slate-400" />
                    Không có bản ghi kiểm toán phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {meta.totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Trang <strong>{meta.page}</strong> / {meta.totalPages} ({meta.total.toLocaleString('vi-VN')} bản ghi)
            </span>
            <div className="flex items-center gap-2">
              <button type="button" className="ui-btn ui-btn-sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Trang trước
              </button>
              <button type="button" className="ui-btn ui-btn-sm" disabled={page >= meta.totalPages} onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}>
                Trang sau
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

